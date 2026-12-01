// ==================== SUPABASE CONFIG ====================
// GANTI dengan punya kamu!
const SUPABASE_URL = 'https://ybledlasmhetpxykwcut.supabase.co';
const SUPABASE_KEY = 'sb_publishable_N3bNC4OCfh0nuaSIBI5HMQ_eCEb6_bd';

const { createClient } = supabase;
const supabaseClient = createClient(SUPABASE_URL, SUPABASE_KEY);