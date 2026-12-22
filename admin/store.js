(function () {
  var KEY = "vp_admin_state_v1";

  var DEFAULT_STATE = {
    activeCustomerId: "VP-1001",
    customers: [
      {
        id: "VP-1001",
        name: "Aarav Sharma",
        phone: "+91 98261 11001",
        stage: "FUNDED",
        signedAt: "2026-11-12 10:15 AM",
        bank: { holder: "Aarav Sharma", bankName: "HDFC Bank", acc: "50100482917841", ifsc: "HDFC0001234", upi: "aarav@okhdfc" },
        inv: 250000,
        interest: 14250,
        bonus: 7500,
        marginPct: 5.7,
        refPct: 6,
        referrals: [
          { id: "VP-1002", name: "Ananya Singh", bonus: 3500, status: "SUCCESS" },
          { id: "VP-1003", name: "Vikram Joshi", bonus: 3000, status: "SUCCESS" },
          { id: "VP-1004", name: "Kabir Mehta", bonus: 1000, status: "PENDING" }
        ],
        chats: [
          { sender: "user", text: "Maine 5000 add kiya hai, kab tak approve hoga?", time: "11:40 AM" },
          { sender: "admin", text: "Check kar rahe hain, verify hote hi credit ho jayega.", time: "11:42 AM" }
        ]
      },
      {
        id: "VP-1002",
        name: "Ananya Singh",
        phone: "+91 98261 11002",
        stage: "FUNDED",
        signedAt: "2026-11-19 04:40 PM",
        bank: { holder: "Ananya Singh", bankName: "ICICI Bank", acc: "004501556619", ifsc: "ICIC0002345", upi: "ananya@icici" },
        inv: 120000,
        interest: 6400,
        bonus: 3500,
        marginPct: 5.3,
        refPct: 6,
        referrals: [
          { id: "VP-1005", name: "Riya Verma", bonus: 3500, status: "SUCCESS" }
        ],
        chats: [
          { sender: "user", text: "Withdrawal status kya hai?", time: "10:15 PM" }
        ]
      },
      {
        id: "VP-1003",
        name: "Vikram Joshi",
        phone: "+91 98261 11003",
        stage: "SIGNED_ONLY",
        signedAt: "2026-12-16 02:10 PM",
        bank: { holder: "Vikram Joshi", bankName: "SBI", acc: "339812008021", ifsc: "SBIN0003456", upi: "vikram@sbi" },
        inv: 0,
        interest: 0,
        bonus: 0,
        marginPct: 0,
        refPct: 6,
        referrals: [],
        chats: [
          { sender: "user", text: "Signup complete ho gaya, bank verify kab hoga?", time: "09:05 AM" }
        ]
      }
    ],
    addFundRequests: [
      { reqId: "AF-901", customerId: "VP-1001", amount: 5000, mode: "UPI", utr: "635412587410", status: "PENDING", time: "Today 11:39 AM" },
      { reqId: "AF-900", customerId: "VP-1002", amount: 25000, mode: "NetBanking", utr: "HDFC00012011", status: "SUCCESS", time: "Yesterday" }
    ],
    withdrawRequests: [
      { reqId: "WD-701", customerId: "VP-1001", amount: 8000, mode: "Bank", utr: "-", status: "PENDING", time: "Today 10:10 AM" },
      { reqId: "WD-700", customerId: "VP-1002", amount: 4000, mode: "UPI", utr: "UTR774122", status: "FAILED", time: "2 days ago" }
    ],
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
        if (!parsed.razorpay) {
          parsed.razorpay = clone(DEFAULT_STATE.razorpay);
        } else if (!parsed.razorpay.minAmount) {
          parsed.razorpay.minAmount = 25000;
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
      return init;
    },
    fmtRs: function (n) {
      var num = Number(n || 0);
      return "Rs. " + num.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    },
    findCustomer: function (st, id) {
      for (var i = 0; i < st.customers.length; i++) {
        if (st.customers[i].id === id) return st.customers[i];
      }
      return st.customers[0] || null;
    },
    recalcCustomer: function (st, customerId) {
      var c = this.findCustomer(st, customerId);
      if (!c) return;
      var approvedAdd = 0;
      st.addFundRequests.forEach(function (r) {
        if (r.customerId === customerId && r.status === "SUCCESS") approvedAdd += Number(r.amount || 0);
      });
      var totalRefBonus = 0;
      (c.referrals || []).forEach(function (rf) {
        if (rf.status === "SUCCESS") totalRefBonus += Number(rf.bonus || 0);
      });
      if (approvedAdd > 0 && c.inv === 0) c.inv = approvedAdd;
      c.stage = c.inv > 0 || approvedAdd > 0 ? "FUNDED" : "SIGNED_ONLY";
      c.bonus = totalRefBonus > 0 ? totalRefBonus : c.bonus;
      c.marginPct = c.inv > 0 ? Number(((c.interest / c.inv) * 100).toFixed(2)) : 0;
    }
  };
})();
