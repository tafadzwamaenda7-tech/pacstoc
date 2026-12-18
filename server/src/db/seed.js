import db, { migrate } from "./database.js";
import { toISODate, addDays } from "../utils/date.js";

function rand(min, max) { return Math.floor(Math.random() * (max - min + 1)) + min; }
function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

function isoDaysAgo(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return toISODate(d);
}
function isoDaysFromNow(n) { return addDays(toISODate(), n); }

function seedUsersIfMissing() {
  const count = db.prepare("SELECT COUNT(*) as c FROM users").get().c;
  if (count > 0) return false;
  const insert = db.prepare("INSERT INTO users (name, role, initials, pin, active) VALUES (?,?,?,?,1)");
  insert.run("Amina Ndlovu", "manager", "AN", "1234");
  insert.run("Tawanda Moyo", "controller", "TM", "2345");
  insert.run("Rudo Chikore", "viewer", "RC", "3456");
  return true;
}

function seedDemoOrdersAndTransfersIfMissing() {
  const poCount = db.prepare("SELECT COUNT(*) as c FROM purchase_orders").get().c;
  const trCount = db.prepare("SELECT COUNT(*) as c FROM transfers").get().c;
  if (poCount > 0 || trCount > 0) return false;

  const loc = (code) => db.prepare("SELECT id FROM locations WHERE code = ?").get(code)?.id;
  const item = (sku) => db.prepare("SELECT id, unit_cost, supplier_id FROM items WHERE sku = ?").get(sku);
  const now = toISODate();
  const poIns = db.prepare(`INSERT INTO purchase_orders (po_number,supplier_id,item_id,destination_location_id,quantity,unit_cost,status,expected_date,created_at) VALUES (?,?,?,?,?,?,?,?,?)`);
  const trIns = db.prepare(`INSERT INTO transfers (transfer_number,item_id,from_location_id,to_location_id,quantity,status,reason,requested_by,created_at) VALUES (?,?,?,?,?,?,?,?,?)`);

  const fuser = item("HP-FU-1102");
  const ssd = item("LPT-SSD-512");
  const drum = item("CN-DR-2420");
  if (fuser && loc("HRE-WS")) poIns.run("PO-DEMO-1001", fuser.supplier_id, fuser.id, loc("HRE-WS"), 5, fuser.unit_cost, "recommended", isoDaysFromNow(7), now);
  if (ssd && loc("HRE-WS")) poIns.run("PO-DEMO-1002", ssd.supplier_id, ssd.id, loc("HRE-WS"), 4, ssd.unit_cost, "approved", isoDaysFromNow(5), now);
  if (drum && loc("BYO-BR")) poIns.run("PO-DEMO-1003", drum.supplier_id, drum.id, loc("BYO-BR"), 3, drum.unit_cost, "ordered", isoDaysFromNow(10), now);

  if (fuser && loc("BYO-BR") && loc("HRE-WS")) trIns.run("TRF-DEMO-1001", fuser.id, loc("BYO-BR"), loc("HRE-WS"), 2, "recommended", "Cover Harare workshop shortage", "System", now);
  if (ssd && loc("GWE-WH") && loc("MSV-BR")) trIns.run("TRF-DEMO-1002", ssd.id, loc("GWE-WH"), loc("MSV-BR"), 1, "approved", "Balance branch stock", "System", now);
  if (drum && loc("GWE-WH") && loc("HRE-WS")) trIns.run("TRF-DEMO-1003", drum.id, loc("GWE-WH"), loc("HRE-WS"), 1, "in_transit", "Support waiting service jobs", "System", now);
  return true;
}

export function seed() {
  migrate();
  const existing = db.prepare("SELECT COUNT(*) as c FROM locations").get();
  if (existing.c > 0) {
    const usersSeeded = seedUsersIfMissing();
    const demoSeeded = seedDemoOrdersAndTransfersIfMissing();
    const parts = [];
    if (usersSeeded) parts.push("demo users added");
    if (demoSeeded) parts.push("demo POs/transfers added");
    return { seeded: false, message: parts.length ? `Existing data kept; ${parts.join(", ")}.` : "Database already contains data." };
  }

  const insertLocation = db.prepare(`INSERT INTO locations (code,name,city,type,lead_time_days,transfer_cost_per_unit) VALUES (?,?,?,?,?,?)`);
  const insertSupplier = db.prepare(`INSERT INTO suppliers (name,contact_name,email,phone,lead_time_days,reliability_score) VALUES (?,?,?,?,?,?)`);
  const insertItem = db.prepare(`INSERT INTO items (sku,name,category,brand,model_compatibility,unit_cost,reorder_point,safety_stock,min_stock,max_stock,supplier_id,is_critical) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`);
  const insertStock = db.prepare(`INSERT INTO stock_levels (location_id,item_id,quantity_on_hand,quantity_reserved,quantity_incoming,updated_at) VALUES (?,?,?,?,?,?)`);
  const insertMovement = db.prepare(`INSERT INTO stock_movements (item_id,location_id,movement_type,quantity,reference_type,reference_id,notes,created_at) VALUES (?,?,?,?,?,?,?,?)`);
  const insertJob = db.prepare(`INSERT INTO jobs (job_number,location_id,customer_name,equipment_brand,equipment_model,job_type,status,opened_at,due_date,closed_at) VALUES (?,?,?,?,?,?,?,?,?,?)`);
  const insertJobPart = db.prepare(`INSERT INTO job_parts (job_id,item_id,quantity_required,quantity_issued,status) VALUES (?,?,?,?,?)`);

  const run = () => {
    // Locations
    const locations = [
      ["HRE-WS", "Harare Workshop", "Harare", "workshop", 1, 1.0],
      ["HRE-BR", "Harare Branch", "Harare", "branch", 1, 0.8],
      ["BYO-BR", "Bulawayo Branch", "Bulawayo", "branch", 3, 4.5],
      ["KWE-BR", "Kwekwe Branch", "Kwekwe", "branch", 2, 3.0],
      ["MSV-BR", "Masvingo Branch", "Masvingo", "branch", 3, 4.0],
      ["GWE-WH", "Gweru Warehouse", "Gweru", "warehouse", 2, 2.5]
    ];
    const locIds = {};
    for (const l of locations) {
      const info = insertLocation.run(...l);
      locIds[l[0]] = info.lastInsertRowid;
    }

    // Suppliers
    const suppliers = [
      ["PrintSource Africa", "Rudo Moyo", "orders@printsource.co.zw", "+263 24 270 1100", 7, 0.94],
      ["CompuParts Distributors", "Tinashe Dube", "sales@compuparts.co.zw", "+263 24 275 2200", 5, 0.91],
      ["Global Imaging Supplies", "Linda Ncube", "linda@globalimaging.com", "+27 11 555 0100", 14, 0.88],
      ["OfficeTech Zimbabwe", "Kudzi Nyathi", "kudzi@officetech.co.zw", "+263 24 290 3344", 4, 0.96]
    ];
    const supplierIds = suppliers.map(s => insertSupplier.run(...s).lastInsertRowid);

    // Items
    const items = [
      ["HP-PR-1020", "HP Pickup Roller (1020/1010)", "Printer Parts", "HP", "LaserJet 1010/1020/1022", 8.50, 15, 8, 10, 80, supplierIds[0], 1],
      ["HP-FU-1102", "HP Fuser Assembly (1102)", "Printer Parts", "HP", "LaserJet P1102/P1108", 45.00, 6, 4, 5, 30, supplierIds[0], 1],
      ["HP-TN-85A", "HP 85A Toner Cartridge", "Consumables", "HP", "LaserJet P1102/M1212", 28.00, 20, 10, 15, 120, supplierIds[3], 0],
      ["HP-TN-410A-BK", "HP 410A Black Toner", "Consumables", "HP", "Color LaserJet Pro M452/M477", 62.00, 10, 6, 8, 60, supplierIds[3], 0],
      ["LPT-RAM-8", "Laptop RAM 8GB DDR4", "Computer Parts", "Generic", "DDR4 SODIMM Laptops", 24.00, 10, 6, 8, 60, supplierIds[1], 0],
      ["LPT-SSD-512", "SSD 512GB SATA", "Computer Parts", "Generic", "2.5-inch SATA Laptops/Desktops", 38.00, 6, 4, 5, 40, supplierIds[1], 0],
      ["LPT-SSD-256", "SSD 256GB SATA", "Computer Parts", "Generic", "2.5-inch SATA Laptops/Desktops", 26.00, 8, 4, 5, 40, supplierIds[1], 0],
      ["HP-MNT-KIT", "HP Maintenance Kit (M402)", "Printer Parts", "HP", "LaserJet Pro M402/M404", 85.00, 4, 2, 3, 20, supplierIds[2], 1],
      ["CN-DR-2420", "Canon Drum Unit (2420)", "Printer Parts", "Canon", "LBP 2420/2460", 52.00, 5, 3, 4, 25, supplierIds[2], 1],
      ["EPS-INK-BK", "Epson Black Ink Bottle 003", "Consumables", "Epson", "L3110/L3150/L3250", 6.50, 30, 15, 20, 150, supplierIds[3], 0],
      ["LPT-ADP-65W", "Laptop Adapter 65W Universal", "Computer Parts", "Generic", "Universal Laptop", 18.00, 8, 5, 6, 50, supplierIds[1], 0],
      ["HP-TRAY-2", "HP Tray 2 Pickup Assembly", "Printer Parts", "HP", "LaserJet Pro M402/M404", 32.00, 4, 2, 3, 20, supplierIds[0], 0]
    ];
    const itemIds = {};
    for (const it of items) {
      const info = insertItem.run(...it);
      itemIds[it[0]] = info.lastInsertRowid;
    }

    // Stock levels - include the exact scenario from spec for HP Fuser
    const stockMatrix = {
      "HP-PR-1020": { "HRE-WS": 18, "HRE-BR": 12, "BYO-BR": 28, "KWE-BR": 10, "MSV-BR": 6, "GWE-WH": 22 },
      "HP-FU-1102": { "HRE-WS": 2,  "HRE-BR": 4,  "BYO-BR": 15, "KWE-BR": 8,  "MSV-BR": 3, "GWE-WH": 6  }, // scenario
      "HP-TN-85A":  { "HRE-WS": 24, "HRE-BR": 30, "BYO-BR": 40, "KWE-BR": 18, "MSV-BR": 14, "GWE-WH": 35 },
      "HP-TN-410A-BK": { "HRE-WS": 6, "HRE-BR": 10, "BYO-BR": 14, "KWE-BR": 5, "MSV-BR": 4, "GWE-WH": 12 },
      "LPT-RAM-8":  { "HRE-WS": 9,  "HRE-BR": 14, "BYO-BR": 12, "KWE-BR": 7,  "MSV-BR": 5, "GWE-WH": 10 },
      "LPT-SSD-512":{ "HRE-WS": 3,  "HRE-BR": 5,  "BYO-BR": 9,  "KWE-BR": 4,  "MSV-BR": 2, "GWE-WH": 8  },
      "LPT-SSD-256":{ "HRE-WS": 7,  "HRE-BR": 8,  "BYO-BR": 11, "KWE-BR": 6,  "MSV-BR": 5, "GWE-WH": 9  },
      "HP-MNT-KIT": { "HRE-WS": 2,  "HRE-BR": 3,  "BYO-BR": 5,  "KWE-BR": 2,  "MSV-BR": 1, "GWE-WH": 4  },
      "CN-DR-2420": { "HRE-WS": 1,  "HRE-BR": 2,  "BYO-BR": 6,  "KWE-BR": 3,  "MSV-BR": 1, "GWE-WH": 4  },
      "EPS-INK-BK": { "HRE-WS": 20, "HRE-BR": 35, "BYO-BR": 45, "KWE-BR": 22, "MSV-BR": 18, "GWE-WH": 40 },
      "LPT-ADP-65W":{ "HRE-WS": 6,  "HRE-BR": 9,  "BYO-BR": 10, "KWE-BR": 5,  "MSV-BR": 4, "GWE-WH": 8  },
      "HP-TRAY-2":  { "HRE-WS": 2,  "HRE-BR": 3,  "BYO-BR": 4,  "KWE-BR": 2,  "MSV-BR": 1, "GWE-WH": 3  }
    };

    const now = toISODate();
    for (const [sku, locMap] of Object.entries(stockMatrix)) {
      for (const [locCode, qty] of Object.entries(locMap)) {
        const reserved = (sku === "HP-FU-1102" && locCode === "HRE-WS") ? 0 : (qty > 10 ? rand(0, 2) : 0);
        const incoming = (sku === "LPT-SSD-512" && locCode === "HRE-WS") ? 2 : 0;
        insertStock.run(locIds[locCode], itemIds[sku], qty, reserved, incoming, now);
      }
    }

    // Historical movements (12 months) - generate realistic monthly issue patterns
    // Base monthly demand per location for key items (total network roughly matches example)
    const demandProfiles = {
      "HP-PR-1020": { base: 35, growth: 0.06, season: { 10: 1.15, 11: 1.25, 0: 1.1, 1: 1.1 } }, // busy Q4/Q1
      "HP-FU-1102": { base: 12, growth: 0.08, season: { 10: 1.1, 11: 1.2, 0: 1.15 } },
      "HP-TN-85A":  { base: 45, growth: 0.04, season: { 10: 1.2, 11: 1.3, 0: 1.1, 5: 0.9 } },
      "HP-TN-410A-BK": { base: 18, growth: 0.03, season: { 10: 1.2, 11: 1.25 } },
      "LPT-RAM-8":  { base: 20, growth: 0.07, season: { 0: 1.2, 1: 1.25, 7: 1.1 } }, // back-to-school/business
      "LPT-SSD-512":{ base: 8,  growth: 0.10, season: { 0: 1.2, 1: 1.3, 6: 1.1 } },
      "LPT-SSD-256":{ base: 10, growth: 0.02, season: { 0: 1.15, 1: 1.2 } },
      "HP-MNT-KIT": { base: 5,  growth: 0.03, season: { 10: 1.2, 11: 1.3 } },
      "CN-DR-2420": { base: 6,  growth: 0.01, season: { 10: 1.15 } },
      "EPS-INK-BK": { base: 38, growth: 0.02, season: { 10: 1.2, 11: 1.25, 0: 1.1 } },
      "LPT-ADP-65W":{ base: 9,  growth: 0.04, season: { 0: 1.15, 1: 1.2 } },
      "HP-TRAY-2":  { base: 4,  growth: 0.02, season: {} }
    };

    const locationWeights = { "HRE-WS": 0.34, "HRE-BR": 0.22, "BYO-BR": 0.18, "KWE-BR": 0.12, "MSV-BR": 0.06, "GWE-WH": 0.08 };
    const today = new Date();

    for (const [sku, profile] of Object.entries(demandProfiles)) {
      for (let monthsAgo = 11; monthsAgo >= 0; monthsAgo--) {
        const d = new Date(Date.UTC(today.getFullYear(), today.getMonth() - monthsAgo, 1));
        const monthIndex = d.getUTCMonth();
        const seasonFactor = profile.season[monthIndex] || 1.0;
        const growthFactor = 1 + (profile.growth * ((11 - monthsAgo) / 11));
        const total = Math.max(1, Math.round(profile.base * seasonFactor * growthFactor + rand(-2, 3)));

        // distribute across locations with some randomness
        let remaining = total;
        const locCodes = Object.keys(locationWeights);
        locCodes.forEach((locCode, idx) => {
          const isLast = idx === locCodes.length - 1;
          const share = isLast ? remaining : Math.max(0, Math.round(total * locationWeights[locCode] + rand(-1, 2)));
          const qty = Math.min(remaining, share);
          remaining -= qty;
          if (qty <= 0) return;
          // spread into 1-3 issue movements within the month
          let left = qty;
          const parts = Math.min(left, rand(1, 3));
          for (let p = 0; p < parts; p++) {
            const isLastPart = p === parts - 1;
            const q = isLastPart ? left : Math.max(1, Math.floor(left / (parts - p)));
            left -= q;
            const day = rand(1, 26);
            const date = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), Math.min(day, 28)));
            const iso = date.toISOString().slice(0, 10);
            insertMovement.run(itemIds[sku], locIds[locCode], 'issue', q, 'work_order', `WO-${iso.slice(0,7).replace('-','')}-${rand(100,999)}`, 'Parts issued for repair/service', iso);
          }
        });
      }

      // add some receipts
      for (const locCode of ["HRE-BR","BYO-BR","GWE-WH"]) {
        const receiptQty = Math.max(2, Math.round(demandProfiles[sku].base * 0.4));
        const daysAgo = rand(15, 70);
        insertMovement.run(itemIds[sku], locIds[locCode], 'receipt', receiptQty, 'purchase_order', `PO-${rand(1000,9999)}`, 'Supplier delivery received', isoDaysAgo(daysAgo));
      }
    }

    // Jobs - include the scenario: Harare has upcoming repair jobs requiring 6 fusers
    const jobs = [
      ["JOB-2401", "HRE-WS", "Delta Beverages", "HP", "LaserJet P1102", "non_warranty", "in_progress", isoDaysAgo(3), isoDaysFromNow(2), null],
      ["JOB-2402", "HRE-WS", "CBZ Bank Avondale", "HP", "LaserJet P1102", "service", "waiting_parts", isoDaysAgo(2), isoDaysFromNow(1), null],
      ["JOB-2403", "HRE-WS", "OK Mart Borrowdale", "HP", "LaserJet P1102", "non_warranty", "open", isoDaysAgo(1), isoDaysFromNow(4), null],
      ["JOB-2404", "HRE-WS", "Ministry of Health", "HP", "LaserJet P1102", "warranty", "open", isoDaysAgo(1), isoDaysFromNow(5), null],
      ["JOB-2405", "HRE-WS", "Econet Shop", "HP", "LaserJet P1102", "service", "open", isoDaysAgo(0), isoDaysFromNow(6), null],
      ["JOB-2406", "HRE-WS", "Stanbic Bank", "HP", "LaserJet Pro M402", "maintenance", "open", isoDaysAgo(1), isoDaysFromNow(7), null],
      ["JOB-2407", "BYO-BR", "ZESA Bulawayo", "HP", "LaserJet P1102", "non_warranty", "in_progress", isoDaysAgo(4), isoDaysFromNow(2), null],
      ["JOB-2408", "KWE-BR", "Kwekwe General Hospital", "Canon", "LBP 2420", "service", "open", isoDaysAgo(2), isoDaysFromNow(3), null],
      ["JOB-2409", "HRE-WS", "Liquid Telecom", "Generic", "Dell Latitude", "non_warranty", "open", isoDaysAgo(1), isoDaysFromNow(3), null],
      ["JOB-2410", "HRE-BR", "FBC Bank", "HP", "LaserJet P1102", "service", "open", isoDaysAgo(0), isoDaysFromNow(5), null],
      ["JOB-2411", "MSV-BR", "N Richards Masvingo", "Epson", "L3250", "non_warranty", "in_progress", isoDaysAgo(2), isoDaysFromNow(1), null],
      ["JOB-2412", "HRE-WS", "Old Mutual", "Generic", "HP ProBook", "non_warranty", "waiting_parts", isoDaysAgo(5), isoDaysFromNow(1), null]
    ];
    const jobIds = {};
    for (const j of jobs) {
      const row = [j[0], locIds[j[1]], j[2], j[3], j[4], j[5], j[6], j[7], j[8], j[9]];
      jobIds[j[0]] = insertJob.run(...row).lastInsertRowid;
    }

    // Job parts - Harare needs 6 fusers across upcoming jobs (matches scenario)
    const jobParts = [
      [jobIds["JOB-2401"], itemIds["HP-FU-1102"], 1, 0, 'planned'],
      [jobIds["JOB-2402"], itemIds["HP-FU-1102"], 2, 0, 'planned'],
      [jobIds["JOB-2403"], itemIds["HP-FU-1102"], 1, 0, 'planned'],
      [jobIds["JOB-2404"], itemIds["HP-FU-1102"], 1, 0, 'planned'],
      [jobIds["JOB-2405"], itemIds["HP-FU-1102"], 1, 0, 'planned'], // total 6
      [jobIds["JOB-2406"], itemIds["HP-MNT-KIT"], 1, 0, 'planned'],
      [jobIds["JOB-2407"], itemIds["HP-FU-1102"], 1, 0, 'planned'],
      [jobIds["JOB-2408"], itemIds["CN-DR-2420"], 1, 0, 'planned'],
      [jobIds["JOB-2409"], itemIds["LPT-RAM-8"], 2, 0, 'planned'],
      [jobIds["JOB-2410"], itemIds["HP-FU-1102"], 1, 0, 'planned'],
      [jobIds["JOB-2411"], itemIds["EPS-INK-BK"], 3, 1, 'reserved'],
      [jobIds["JOB-2412"], itemIds["LPT-SSD-512"], 1, 0, 'planned']
    ];
    for (const jp of jobParts) insertJobPart.run(...jp);

    // Mark Harare reserved for the 6 fuser demand? We'll keep reserved at 0 in stock but jobs drive commitment.
    // Also set some reserved quantities to reflect reality
    db.prepare("UPDATE stock_levels SET quantity_reserved = 2 WHERE location_id = ? AND item_id = ?").run(locIds["HRE-WS"], itemIds["LPT-SSD-512"]);
    db.prepare("UPDATE stock_levels SET quantity_reserved = 1 WHERE location_id = ? AND item_id = ?").run(locIds["HRE-WS"], itemIds["HP-MNT-KIT"]);

    // Demo users (seeded on fresh DB as well)
    seedUsersIfMissing();
    seedDemoOrdersAndTransfersIfMissing();
  };

  db.exec('BEGIN IMMEDIATE');
  try { run(); db.exec('COMMIT'); } catch (e) { try { db.exec('ROLLBACK'); } catch {} throw e; }
  return { seeded: true, message: "Database seeded with First Pack Services demo data." };
}


if (process.argv[1] && process.argv[1].endsWith('seed.js')) {
  const result = seed();
  console.log(result.message);
}
