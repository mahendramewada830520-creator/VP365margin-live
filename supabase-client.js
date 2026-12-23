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

  function msgKey(m, idx) {
    if (m && m.id) return String(m.id);
    return [
      String((m && (m.from || m.sender)) || ""),
      String((m && (m.createdAt || m.time)) || ""),
      String((m && m.text) || ""),
      String((m && m.attachment && m.attachment.name) || ""),
      String(idx || 0)
    ].join("|");
  }

  function mergeChats(a, b) {
    var map = {};
    [].concat(Array.isArray(a) ? a : [], Array.isArray(b) ? b : []).forEach(function (m, i) {
      if (!m) return;
      var k = msgKey(m, i);
      map[k] = Object.assign({}, map[k] || {}, m);
    });
    return Object.values(map).sort(function (x, y) {
      var tx = Date.parse(x.createdAt || 0) || 0;
      var ty = Date.parse(y.createdAt || 0) || 0;
      return tx - ty;
    });
  }

  function mapCustomerFromDb(row) {
    var bank = row.bank && typeof row.bank === "object" ? row.bank : {};
    return {
      id: row.id,
      name: row.name || "",
      phone: row.phone || "",
      password: row.password || "",
      referralBy: row.referral_by || row.referralBy || "",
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

    var dbCustomers = custRows.map(mapCustomerFromDb);
    var localCustomers = Array.isArray(localSt.customers) ? localSt.customers : [];
    var localThreads = (localSt.supportThreads && typeof localSt.supportThreads === "object")
      ? localSt.supportThreads
      : {};

    // Union merge customers & preserve chats/threads without wiping local/admin replies
    var custMap = {};
    var mergedThreads = Object.assign({}, localThreads);

    dbCustomers.forEach(function (dc) {
      if (!dc || !dc.id) return;
      custMap[dc.id] = Object.assign({}, dc);
      if (Array.isArray(dc.chats) && dc.chats.length) {
        mergedThreads[dc.id] = mergeChats(mergedThreads[dc.id], dc.chats);
      }
    });

    localCustomers.forEach(function (lc) {
      if (!lc || !lc.id) return;
      var prev = custMap[lc.id] || {};
      var combinedChats = mergeChats(prev.chats, lc.chats);
      if (mergedThreads[lc.id]) {
        combinedChats = mergeChats(combinedChats, mergedThreads[lc.id]);
      }
      custMap[lc.id] = Object.assign({}, prev, lc, { chats: combinedChats });
      if (combinedChats.length) {
        mergedThreads[lc.id] = combinedChats;
      }
    });

    var customers = Object.values(custMap);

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

    // Respect session/local activeCustomerId; never hijack to customers[0]
    var sessionUid = "";
    try { sessionUid = String(sessionStorage.getItem("vp_active_customer_id") || "").trim(); } catch (e) {}
    var savedUid = "";
    try { savedUid = String(localStorage.getItem("vp_active_customer_id") || "").trim(); } catch (e) {}
    var activeId = sessionUid || savedUid || String(localSt.activeCustomerId || "").trim();

    var merged = Object.assign({}, localSt, {
      activeCustomerId: activeId,
      customers: customers,
      supportThreads: mergedThreads,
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

    var localSt = readLocalState();
    var localThreads = (localSt.supportThreads && typeof localSt.supportThreads === "object")
      ? localSt.supportThreads
      : {};
    var mergedChats = mergeChats(customer.chats, localThreads[customer.id]);

    var payload = {
      id: customer.id,
      name: customer.name || "User",
      phone: customer.phone || "",
      password: customer.password || "",
      referral_by: customer.referralBy || customer.referral_by || "",
      stage: customer.stage || "SIGNED_ONLY",
      signed_at: customer.signedAt || new Date().toLocaleString("en-IN"),
      bank: customer.bank || { holder: "", bankName: "", acc: "", ifsc: "", upi: "" },
      inv: Number(customer.inv || 0),
      interest: Number(customer.interest || 0),
      bonus: Number(customer.bonus || 0),
      margin_pct: Number(customer.marginPct || 0),
      ref_pct: Number(customer.refPct || 6),
      referrals: Array.isArray(customer.referrals) ? customer.referrals : [],
      chats: mergedChats,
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

  async function sendSupportMessage(msg) {
    if (!isConfigured() || !msg || !msg.customerId) return null;
    var localSt = readLocalState();
    var cust = (Array.isArray(localSt.customers) ? localSt.customers : []).find(function (c) {
      return c && c.id === msg.customerId;
    });
    var threads = (localSt.supportThreads && typeof localSt.supportThreads === "object")
      ? localSt.supportThreads
      : {};
    var threadChats = mergeChats(cust && cust.chats, threads[msg.customerId]);
    threadChats = mergeChats(threadChats, [msg]);

    if (cust) {
      return upsertCustomer(Object.assign({}, cust, { chats: threadChats }));
    }
    return null;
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
    async function fetchMenuConfig() {
      var rows = await request("vp_app_config?id=eq.global&select=menu_config");
      return (rows && rows[0] && rows[0].menu_config) || null;
    }

    async function saveMenuConfig(menuConfig) {
      var payload = [{
        id: "global",
        menu_config: menuConfig || {},
        updated_at: new Date().toISOString()
      }];
      var rows = await request("vp_app_config?on_conflict=id", {
        method: "POST",
        headers: {
          "Prefer": "resolution=merge-duplicates,return=representation"
        },
        body: JSON.stringify(payload)
      });
      return (rows && rows[0] && rows[0].menu_config) || menuConfig;
    }
  window.VPSupabase = {
    isConfigured: isConfigured,
    fetchLiveState: fetchLiveState,
    upsertCustomer: upsertCustomer,
    sendSupportMessage: sendSupportMessage,
    insertTransaction: insertTransaction,
    updateTransactionStatus: updateTransactionStatus,
    saveRazorpaySettings: saveRazorpaySettings
          fetchMenuConfig: fetchMenuConfig,
      saveMenuConfig: saveMenuConfig,
  };
})();
