const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
let currentUser = null;
let vehiclesCache = [];
let entriesCache = [];

const fmt = (n) => "PKR " + Math.round(Number(n || 0)).toLocaleString("en-PK");

// 1. AUTHENTICATION
async function checkSession() {
  const { data: { session } } = await db.auth.getSession();
  if (session) {
    currentUser = session.user;
    document.getElementById("auth-screen").classList.add("hidden");
    document.getElementById("app-screen").classList.remove("hidden");
    document.getElementById("current-user-email").textContent = currentUser.email;
    await loadAllData();
    subscribeRealtime();
  }
}

document.getElementById("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = document.getElementById("login-email").value.trim();
  const password = document.getElementById("login-password").value;
  const { error } = await db.auth.signInWithPassword({ email, password });
  if (error) {
    document.getElementById("auth-error").textContent = error.message;
  } else {
    checkSession();
  }
});

document.getElementById("logout-btn").addEventListener("click", async () => {
  await db.auth.signOut();
  location.reload();
});

// 2. LOAD & REAL-TIME SYNC ACROSS ALL DEVICES
async function loadAllData() {
  const [vRes, jRes, aRes] = await Promise.all([
    db.from("vehicles").select("*").order("created_at", { ascending: false }),
    db.from("journal_entries").select("*, journal_lines(*)").order("created_at", { ascending: false }),
    db.from("audit_logs").select("*").order("created_at", { ascending: false }).limit(50)
  ]);
  vehiclesCache = vRes.data || [];
  entriesCache = jRes.data || [];
  renderVehicles();
  renderLedger();
  renderAudit(aRes.data || []);
  updateKPIs();
}

function subscribeRealtime() {
  db.channel("ckz-live")
    .on("postgres_changes", { event: "*", schema: "public", table: "vehicles" }, loadAllData)
    .on("postgres_changes", { event: "*", schema: "public", table: "journal_entries" }, loadAllData)
    .on("postgres_changes", { event: "*", schema: "public", table: "audit_logs" }, loadAllData)
    .subscribe();
}

// 3. DOUBLE-ENTRY VOUCHER ENGINE
async function postJournalVoucher(description, reference, lines) {
  const entryId = "JV-" + Date.now().toString().slice(-6);
  await db.from("journal_entries").insert({
    id: entryId,
    description,
    reference,
    created_by: currentUser.email
  });
  const formattedLines = lines.map((l) => ({
    entry_id: entryId,
    account_code: l.code,
    account_name: l.name,
    debit: l.debit || 0,
    credit: l.credit || 0
  }));
  await db.from("journal_lines").insert(formattedLines);
}

async function logAudit(action, details) {
  await db.from("audit_logs").insert({
    user_email: currentUser.email,
    action,
    details
  });
}

// 4. IMPORT CALCULATOR & CAPITALIZATION
function calcLandedCost() {
  const fob = Number(document.getElementById("imp-fob").value || 0);
  const fxJpy = Number(document.getElementById("imp-fx-jpy").value || 0);
  const freight = Number(document.getElementById("imp-freight").value || 0);
  const fxUsd = Number(document.getElementById("imp-fx-usd").value || 0);
  const customs = Number(document.getElementById("imp-customs").value || 0);
  const clearing = Number(document.getElementById("imp-clearing").value || 0);
  const total = Math.round(fob * fxJpy + freight * fxUsd + customs + clearing);
  document.getElementById("live-landed-cost").textContent = fmt(total);
  return total;
}

["imp-fob", "imp-fx-jpy", "imp-freight", "imp-fx-usd", "imp-customs", "imp-clearing"].forEach((id) => {
  document.getElementById(id).addEventListener("input", calcLandedCost);
});

document.querySelectorAll(".preset-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const cc = btn.dataset.cc;
    const p = SHOWROOM_CONFIG.dutyPresets[cc];
    document.getElementById("imp-cc").value = cc;
    document.getElementById("imp-customs").value = p.dutyPkr;
    document.getElementById("imp-clearing").value = p.clearingPkr;
    calcLandedCost();
  });
});

document.getElementById("import-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const landed = calcLandedCost();
  const chassis = document.getElementById("imp-chassis").value.trim().toUpperCase();
  const model = document.getElementById("imp-model").value.trim();
  const vehicleId = "CAR-" + Date.now().toString().slice(-5);

  await db.from("vehicles").insert({
    id: vehicleId,
    chassis,
    make_model: model,
    year: Number(document.getElementById("imp-year").value),
    cc: Number(document.getElementById("imp-cc").value),
    color: document.getElementById("imp-color").value.trim(),
    status: document.getElementById("imp-status").value,
    fob_jpy: Number(document.getElementById("imp-fob").value),
    freight_usd: Number(document.getElementById("imp-freight").value),
    fx_jpy: Number(document.getElementById("imp-fx-jpy").value),
    fx_usd: Number(document.getElementById("imp-fx-usd").value),
    customs_pkr: Number(document.getElementById("imp-customs").value),
    clearing_pkr: Number(document.getElementById("imp-clearing").value),
    landed_cost_pkr: landed,
    asking_price_pkr: Number(document.getElementById("imp-asking").value),
    created_by: currentUser.email
  });

  await postJournalVoucher(`Import Capitalization: ${model} (${chassis})`, chassis, [
    { code: "1200", name: "Vehicle Inventory (Specific ID)", debit: landed, credit: 0 },
    { code: "1010", name: "Bank / Import LC & Customs Clearing", debit: 0, credit: landed }
  ]);

  await logAudit("Imported Vehicle", `${model} (${chassis}) — Landed Cost ${fmt(landed)}`);
  e.target.reset();
  calcLandedCost();
  document.querySelector('[data-tab="tab-inventory"]').click();
});

// 5. TOKEN BOOKINGS & FINAL SALES
function openDealModal(vehicleId, type) {
  const car = vehiclesCache.find((v) => v.id === vehicleId);
  document.getElementById("deal-vehicle-id").value = vehicleId;
  document.getElementById("deal-type").value = type;
  document.getElementById("deal-customer").value = car.customer_name || "";
  document.getElementById("deal-phone").value = car.customer_phone || "";
  document.getElementById("modal-title").textContent = type === "BOOK" ? "Record Customer Token Advance" : "Complete Final Vehicle Sale";
  document.getElementById("modal-subtitle").textContent = `${car.make_model} — Chassis: ${car.chassis}`;
  document.getElementById("deal-amount-label").textContent = type === "BOOK" ? "Token Advance Received (PKR)" : "Final Agreed Sale Price (PKR)";
  document.getElementById("deal-amount").value = type === "BOOK" ? 200000 : car.asking_price_pkr;
  document.getElementById("deal-modal").classList.remove("hidden");
}

document.getElementById("close-modal-btn").addEventListener("click", () => {
  document.getElementById("deal-modal").classList.add("hidden");
});

document.getElementById("deal-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const id = document.getElementById("deal-vehicle-id").value;
  const type = document.getElementById("deal-type").value;
  const customer = document.getElementById("deal-customer").value.trim();
  const phone = document.getElementById("deal-phone").value.trim();
  const amount = Number(document.getElementById("deal-amount").value);
  const car = vehiclesCache.find((v) => v.id === id);

  if (type === "BOOK") {
    const newAdvance = Number(car.booking_advance_pkr || 0) + amount;
    await db.from("vehicles").update({
      status: "Booked",
      booking_advance_pkr: newAdvance,
      customer_name: customer,
      customer_phone: phone
    }).eq("id", id);

    await postJournalVoucher(`Customer Token Advance: ${car.make_model} (${customer})`, car.chassis, [
      { code: "1010", name: "Showroom Bank / Cash", debit: amount, credit: 0 },
      { code: "2020", name: "Customer Booking Advances", debit: 0, credit: amount }
    ]);
    await logAudit("Token Booking", `${fmt(amount)} from ${customer} for ${car.chassis}`);
  } else {
    const priorToken = Number(car.booking_advance_pkr || 0);
    const balanceCash = amount - priorToken;
    await db.from("vehicles").update({
      status: "Sold",
      sold_price_pkr: amount,
      customer_name: customer,
      customer_phone: phone
    }).eq("id", id);

    const lines = [];
    if (balanceCash > 0) lines.push({ code: "1010", name: "Showroom Bank / Cash", debit: balanceCash, credit: 0 });
    if (priorToken > 0) lines.push({ code: "2020", name: "Customer Booking Advances", debit: priorToken, credit: 0 });
    lines.push({ code: "4000", name: "Vehicle Sales Revenue", debit: 0, credit: amount });
    lines.push({ code: "5000", name: "Cost of Vehicles Sold (COGS)", debit: car.landed_cost_pkr, credit: 0 });
    lines.push({ code: "1200", name: "Vehicle Inventory (Specific ID)", debit: 0, credit: car.landed_cost_pkr });

    await postJournalVoucher(`Final Sale: ${car.make_model} to ${customer}`, car.chassis, lines);
    await logAudit("Completed Sale", `Sold ${car.chassis} to ${customer} for ${fmt(amount)}`);
  }

  document.getElementById("deal-modal").classList.add("hidden");
});

// 6. RENDER TABLES & KPIs
function renderVehicles() {
  const q = document.getElementById("search-stock").value.toLowerCase();
  const tbody = document.getElementById("vehicles-tbody");
  tbody.innerHTML = vehiclesCache
    .filter((v) => v.chassis.toLowerCase().includes(q) || v.make_model.toLowerCase().includes(q))
    .map((v) => {
      const badgeClass = v.status === "Sold" ? "badge-sold" : v.status === "Booked" ? "badge-booked" : "badge-avail";
      const actions = v.status === "Sold"
        ? `<span style="color:var(--success); font-weight:600;">Profit: ${fmt(v.sold_price_pkr - v.landed_cost_pkr)}</span>`
        : `<button class="btn btn-outline btn-sm" onclick="openDealModal('${v.id}','BOOK')">+ Token</button>
           <button class="btn btn-success btn-sm" onclick="openDealModal('${v.id}','SELL')">Sell Car</button>`;
      return `<tr>
        <td><strong>${v.make_model} (${v.year})</strong><br><span style="color:var(--muted); font-size:0.8rem;">${v.chassis} • ${v.cc}cc</span></td>
        <td><span class="badge ${badgeClass}">${v.status}</span></td>
        <td>${fmt(v.landed_cost_pkr)}</td>
        <td>${fmt(v.asking_price_pkr)}</td>
        <td>${v.customer_name ? `${v.customer_name}<br><small style="color:var(--warning)">Token: ${fmt(v.booking_advance_pkr)}</small>` : "—"}</td>
        <td>${actions}</td>
      </tr>`;
    }).join("");
}

function renderLedger() {
  const tbody = document.getElementById("ledger-tbody");
  tbody.innerHTML = entriesCache.map((e) =>
    (e.journal_lines || []).map((l, idx) => `<tr>
      <td>${idx === 0 ? `<strong>${e.entry_date}</strong><br><small style="color:var(--muted)">${e.id}</small>` : ""}</td>
      <td>${idx === 0 ? `${e.description}<br><small style="color:var(--muted)">By: ${e.created_by}</small>` : ""}</td>
      <td>${l.account_code} — ${l.account_name}</td>
      <td>${l.debit > 0 ? fmt(l.debit) : "—"}</td>
      <td>${l.credit > 0 ? fmt(l.credit) : "—"}</td>
    </tr>`).join("")
  ).join("");
}

function renderAudit(logs) {
  document.getElementById("audit-tbody").innerHTML = logs.map((l) => `<tr>
    <td>${new Date(l.created_at).toLocaleString()}</td>
    <td>${l.user_email}</td>
    <td><strong>${l.action}</strong></td>
    <td>${l.details || ""}</td>
  </tr>`).join("");
}

function updateKPIs() {
  const stockVal = vehiclesCache.filter((v) => v.status !== "Sold").reduce((s, v) => s + Number(v.landed_cost_pkr), 0);
  const advances = vehiclesCache.filter((v) => v.status === "Booked").reduce((s, v) => s + Number(v.booking_advance_pkr), 0);
  const soldCars = vehiclesCache.filter((v) => v.status === "Sold");
  const sales = soldCars.reduce((s, v) => s + Number(v.sold_price_pkr), 0);
  const cogs = soldCars.reduce((s, v) => s + Number(v.landed_cost_pkr), 0);

  document.getElementById("kpi-stock").textContent = fmt(stockVal);
  document.getElementById("kpi-advances").textContent = fmt(advances);
  document.getElementById("kpi-sales").textContent = fmt(sales);
  document.getElementById("kpi-profit").textContent = fmt(sales - cogs);
}

// 7. CSV EXPORT FOR EXCEL
document.getElementById("export-csv-btn").addEventListener("click", () => {
  const rows = [["Entry ID", "Date", "Description", "Created By", "Account Code", "Account Name", "Debit (PKR)", "Credit (PKR)"]];
  entriesCache.forEach((e) => {
    (e.journal_lines || []).forEach((l) => {
      rows.push([e.id, e.entry_date, `"${e.description.replace(/"/g, '""')}"`, e.created_by, l.account_code, `"${l.account_name}"`, l.debit || 0, l.credit || 0]);
    });
  });
  const csv = rows.map((r) => r.join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `ckz-cars-ledger-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
});

// Navigation & Search
document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.add("hidden"));
    btn.classList.add("active");
    document.getElementById(btn.dataset.tab).classList.remove("hidden");
  });
});

document.getElementById("search-stock").addEventListener("input", renderVehicles);
calcLandedCost();
checkSession();
