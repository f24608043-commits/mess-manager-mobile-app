import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://jurofbvwxvfvpqmcphal.supabase.co';
const supabaseKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_s1aaN9ZlMldE9hrZi2IUrQ_q0hObEWN';

export const supabase = createClient(supabaseUrl, supabaseKey);
