(function () {
  var LOCAL_KEY = "vp_admin_state_v1";

  function getConfig() {
    var cfg = window.VPSupabaseConfig || {};
    var url = String(cfg.url || "").trim().replace(/\/+$/, "");
    var anonKey = String(cfg.anonKey || "").trim();
    return { url: url, anonKey: anonKey };
  }

  function isConfigured() {
    var cfg = getConfig();
    if (!cfg.url || !cfg.anonKey) return false;
    if (cfg.url.indexOf("YOUR_PROJECT_REF") !== -1) return false;
    if (cfg.anonKey.indexOf("YOUR_SUPABASE_") !== -1) return false;
    return true;
  }

  async function request(path, opts) {
    if (!isConfigured()) return null;
    var cfg = getConfig();
    opts = opts || {};

    var headers = Object.assign({
      "apikey": cfg.anonKey,
      "Authorization": "Bearer " + cfg.anonKey,
      "Content-Type": "application/json",
      "Prefer": "return=representation"
    }, opts.headers || {});

    var res = await fetch(cfg.url + "/rest/v1/" + path, Object.assign({}, opts, {
      headers: headers
    }));

    if (!res.ok) {
      var errText = await res.text();
      throw new Error(errText || ("Supabase HTTP " + res.status));
    }

    var text = await res.text();
    return text ? JSON.parse(text) : null;
  }

  function readLocalState() {
    try {
      return JSON.parse(localStorage.getItem(LOCAL_KEY) || "{}");
    } catch (e) {
      return {};
    }
  }

  function writeLocalState(state) {
    try {
      localStorage.setItem(LOCAL_KEY, JSON.stringify(state));
    } catch (e) {}
  }

  function mapCustomerFromDb(row) {
    var bank = row.bank && typeof row.bank === "object" ? row.bank : {};
    return {
      id: row.id,
      name: row.name || "",
      phone: row.phone || "",
      stage: row.stage || "SIGNED_ONLY",
      signedAt: row.signed_at || "",
      bank: {
        holder: bank.holder || row.name || "",
        bankName: bank.bankName || "",
        acc: bank.acc || "",
        ifsc: bank.ifsc || "",
        upi: bank.upi || ""
      },
      inv: Number(row.inv || 0),
      interest: Number(row.interest || 0),
      bonus: Number(row.bonus || 0),
      marginPct: Number(row.margin_pct || 0),
      refPct: Number(row.ref_pct || 6),
      referrals: Array.isArray(row.referrals) ? row.referrals : [],
      chats: Array.isArray(row.chats) ? row.chats : []
    };
  }

  async function fetchLiveState() {
    var localSt = readLocalState();
    if (!isConfigured()) return localSt;

    var results = await Promise.all([
      request("vp_customers?order=updated_at.desc"),
      request("vp_transactions?order=created_at.desc"),
      request("vp_settings?id=eq.main")
    ]);

    var custRows = Array.isArray(results[0]) ? results[0] : [];
    var txRows = Array.isArray(results[1]) ? results[1] : [];
    var setRow = (Array.isArray(results[2]) && results[2][0]) ? results[2][0] : {};

    var customers = custRows.map(mapCustomerFromDb);
    var addFundRequests = [];
    var withdrawRequests = [];

    txRows.forEach(function (t) {
      var item = {
        reqId: t.req_id,
        customerId: t.customer_id,
        customerName: t.customer_name || "",
        amount: Number(t.amount || 0),
        mode: t.mode || "",
        utr: t.utr || "-",
        status: t.status || "PENDING",
        time: t.created_label || ""
      };
      if (t.kind === "ADD_FUND") addFundRequests.push(item);
      else withdrawRequests.push(item);
    });

    var activeId = localSt.activeCustomerId || (customers[0] && customers[0].id) || "";
    if (activeId && !customers.some(function (c) { return c.id === activeId; })) {
      activeId = (customers[0] && customers[0].id) || "";
    }

    var merged = Object.assign({}, localSt, {
      activeCustomerId: activeId,
      customers: customers,
      addFundRequests: addFundRequests,
      withdrawRequests: withdrawRequests,
      razorpay: Object.assign(
        { enabled: true, keyId: "", merchantName: "VP365 Margin", paymentLink: "", minAmount: 25000 },
        setRow.razorpay || {}
      ),
      referralCampaign: Object.assign({ defaultPct: 6 }, setRow.referral_campaign || {}),
      menuConfig: Object.assign({}, localSt.menuConfig || {}, setRow.menu_config || {})
    });

    writeLocalState(merged);
    return merged;
  }

  async function upsertCustomer(customer) {
    if (!isConfigured() || !customer || !customer.id) return null;

    var payload = {
      id: customer.id,
      name: customer.name || "User",
      phone: customer.phone || "",
      stage: customer.stage || "SIGNED_ONLY",
      signed_at: customer.signedAt || new Date().toLocaleString("en-IN"),
      bank: customer.bank || { holder: "", bankName: "", acc: "", ifsc: "", upi: "" },
      inv: Number(customer.inv || 0),
      interest: Number(customer.interest || 0),
      bonus: Number(customer.bonus || 0),
      margin_pct: Number(customer.marginPct || 0),
      ref_pct: Number(customer.refPct || 6),
      referrals: Array.isArray(customer.referrals) ? customer.referrals : [],
      chats: Array.isArray(customer.chats) ? customer.chats : [],
      updated_at: new Date().toISOString()
    };

    return request("vp_customers?on_conflict=id", {
      method: "POST",
      headers: {
        "Prefer": "resolution=merge-duplicates,return=representation"
      },
      body: JSON.stringify(payload)
    });
  }

  async function insertTransaction(tx) {
    if (!isConfigured() || !tx || !tx.reqId) return null;

    var payload = {
      req_id: tx.reqId,
      customer_id: tx.customerId || null,
      customer_name: tx.customerName || "",
      kind: tx.kind === "ADD_FUND" ? "ADD_FUND" : "WITHDRAW",
      amount: Number(tx.amount || 0),
      mode: tx.mode || "",
      utr: tx.utr || "-",
      status: tx.status || "PENDING",
      created_label: tx.time || new Date().toLocaleString("en-IN")
    };

    return request("vp_transactions", {
      method: "POST",
      body: JSON.stringify(payload)
    });
  }

  async function updateTransactionStatus(reqId, status, utr) {
    if (!isConfigured() || !reqId) return null;
    var body = { status: status };
    if (typeof utr === "string") body.utr = utr;

    return request("vp_transactions?req_id=eq." + encodeURIComponent(reqId), {
      method: "PATCH",
      body: JSON.stringify(body)
    });
  }

  async function saveRazorpaySettings(razorpayConfig) {
    if (!isConfigured()) return null;
    return request("vp_settings?id=eq.main", {
      method: "PATCH",
      body: JSON.stringify({
        razorpay: razorpayConfig || {},
        updated_at: new Date().toISOString()
      })
    });
  }

  window.VPSupabase = {
    isConfigured: isConfigured,
    fetchLiveState: fetchLiveState,
    upsertCustomer: upsertCustomer,
    insertTransaction: insertTransaction,
    updateTransactionStatus: updateTransactionStatus,
    saveRazorpaySettings: saveRazorpaySettings
  };
})();

