import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://jkpnvtwvtzbfgnhhroam.supabase.co';
const supabaseKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_-_vESxCNNzwoQ84VXa-HWg_wMwdsYUY';

export const supabase = createClient(supabaseUrl, supabaseKey);
