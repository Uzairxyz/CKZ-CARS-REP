// Paste your Supabase Project URL and Anon Key here:
const SUPABASE_URL = "https://ynilwjfecftyjdqrzzai.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_QnzzlcXiv6wHMF5kWTnUGw_oGbzTkjA";

// Default Exchange Rates & Pakistan Customs Presets (Edit anytime!)
const SHOWROOM_CONFIG = {
  showroomName: "CKZ Cars Karachi",
  defaultJpyRate: 1.85,
  defaultUsdRate: 278.50,
  dutyPresets: {
    "660": { label: "660cc Kei Car (Alto/Mira)", dutyPkr: 980000, clearingPkr: 135000 },
    "1000": { label: "1000cc Petrol (Raize/Vitz)", dutyPkr: 2150000, clearingPkr: 165000 },
    "1500": { label: "1500cc Hybrid (Vezel/Yaris Cross)", dutyPkr: 3650000, clearingPkr: 195000 }
  }
};
