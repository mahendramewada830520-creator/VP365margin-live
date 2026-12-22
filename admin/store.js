(function () {
  var KEY = "vp_admin_state_v1";

  var DEFAULT_STATE = {
    activeCustomerId: "",
    customers: [],
    addFundRequests: [],
    withdrawRequests: [],
    supportThreads: {},
    supportQueue: [],
    referralCampaign: {
      defaultPct: 6,
      photoUrl: "https://res.cloudinary.com/hiphhmfg/image/upload/f_auto,q_auto/93085",
      caption: "Refer & Earn live margin bonus - share your code now!"
    },
    razorpay: {
      enabled: true,
      keyId: "",
      merchantName: "VP365 Margin",
      paymentLink: "",
      minAmount: 25000
    },
    menuConfig: {
      terms: "All margin allocations are subject to risk disclosures, verification, and platform settlement timelines.",
      safety: "Escrow-backed fund routing with UTR verification before marking any deposit SUCCESS.",
      security: "Session protection, OTP checks, and masked account displays on user views.",
      privacy: "Customer bank details and chat logs are restricted to authorized admin sessions.",
      customLines: [
        "Minimum withdrawal limit: Rs. 1,000 (verified bank required).",
        "Referral bonus activates once the referred user completes verification."
      ]
    }
  };

  function clone(obj) { return JSON.parse(JSON.stringify(obj)); }

  window.VPStore = {
    key: KEY,
    load: function () {
      try {
        var raw = localStorage.getItem(KEY);
        if (!raw) {
          var init = clone(DEFAULT_STATE);
          localStorage.setItem(KEY, JSON.stringify(init));
          return init;
        }
        var parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object") parsed = clone(DEFAULT_STATE);
        if (!Array.isArray(parsed.customers)) parsed.customers = [];
        if (!Array.isArray(parsed.addFundRequests)) parsed.addFundRequests = [];
        if (!Array.isArray(parsed.withdrawRequests)) parsed.withdrawRequests = [];
        if (!parsed.supportThreads || typeof parsed.supportThreads !== "object") parsed.supportThreads = {};
        if (!parsed.razorpay) {
          parsed.razorpay = clone(DEFAULT_STATE.razorpay);
        } else if (!parsed.razorpay.minAmount) {
          parsed.razorpay.minAmount = 25000;
        }
        if (!parsed.referralCampaign) {
          parsed.referralCampaign = clone(DEFAULT_STATE.referralCampaign);
        }
        if (!parsed.menuConfig) {
          parsed.menuConfig = clone(DEFAULT_STATE.menuConfig);
        }
        return parsed;
      } catch (e) {
        return clone(DEFAULT_STATE);
      }
    },
    save: function (st) {
      try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {}
    },
    reset: function () {
      var init = clone(DEFAULT_STATE);
      this.save(init);
      try {
        localStorage.removeItem("vp_active_customer_id");
        sessionStorage.removeItem("vp_active_customer_id");
        sessionStorage.removeItem("vp_signup_just_done");
      } catch (e) {}
      return init;
    },
    fmtRs: function (n) {
      var num = Number(n || 0);
      return "Rs. " + num.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    },
    findCustomer: function (st, id) {
      if (!st || !Array.isArray(st.customers) || !id) return null;
      for (var i = 0; i < st.customers.length; i++) {
        if (st.customers[i] && st.customers[i].id === id) return st.customers[i];
      }
      return null;
    },
    recalcCustomer: function (st, customerId) {
      var c = this.findCustomer(st, customerId);
      if (!c) return;
      var approvedAdd = 0;
      (Array.isArray(st.addFundRequests) ? st.addFundRequests : []).forEach(function (r) {
        if (r && r.customerId === customerId && r.status === "SUCCESS") approvedAdd += Number(r.amount || 0);
      });
      var totalRefBonus = 0;
      (c.referrals || []).forEach(function (rf) {
        if (rf && rf.status === "SUCCESS") totalRefBonus += Number(rf.bonus || 0);
      });
      if (approvedAdd > 0 && Number(c.inv || 0) === 0) c.inv = approvedAdd;
      c.stage = (Number(c.inv || 0) > 0 || approvedAdd > 0) ? "FUNDED" : "SIGNED_ONLY";
      if (totalRefBonus > 0) c.bonus = totalRefBonus;
      c.marginPct = Number(c.inv || 0) > 0 ? Number(((Number(c.interest || 0) / Number(c.inv || 0)) * 100).toFixed(2)) : 0;
    }
  };
})();
