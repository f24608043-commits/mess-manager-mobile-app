import React, { useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, ScrollView, StyleSheet,
  ActivityIndicator, Modal, FlatList, KeyboardAvoidingView, Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { colors, money, num, qty as fmtQty } from './theme';

// ---------- layout ----------
export function Screen({ children, scroll = true, pad = true }: {
  children: React.ReactNode; scroll?: boolean; pad?: boolean;
}) {
  const inner = pad ? <View style={s.pad}>{children}</View> : children;
  if (!scroll) return <View style={s.screen}>{inner}</View>;
  return (
    <ScrollView style={s.screen} contentContainerStyle={{ paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
      {inner}
    </ScrollView>
  );
}
export function Card({ children, style }: { children: React.ReactNode; style?: any }) {
  return <View style={[s.card, style]}>{children}</View>;
}
export function Row({ children, style }: { children: React.ReactNode; style?: any }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center' }, style]}>{children}</View>;
}
export function Spacer({ h = 8 }: { h?: number }) { return <View style={{ height: h }} />; }
export function Muted({ children, style, numberOfLines }: { children: React.ReactNode; style?: any; numberOfLines?: number }) {
  return <Text style={[s.muted, style]} numberOfLines={numberOfLines}>{children}</Text>;
}
export function Title({ children, size = 20 }: { children: React.ReactNode; size?: number }) {
  return <Text style={[s.title, { fontSize: size }]}>{children}</Text>;
}
export function SectionTitle({ children, style }: { children: React.ReactNode; style?: any }) {
  return <Text style={[s.section, style]}>{children}</Text>;
}

// ---------- buttons ----------
export function Btn({ label, onPress, icon, color = colors.primary, disabled, small, outline }: {
  label: string; onPress: () => void; icon?: keyof typeof Ionicons.glyphMap;
  color?: string; disabled?: boolean; small?: boolean; outline?: boolean;
}) {
  return (
    <TouchableOpacity
      style={[s.btn, small && s.btnSmall,
        outline ? { backgroundColor: 'transparent', borderWidth: 1.5, borderColor: color } : { backgroundColor: color },
        disabled && { opacity: 0.5 }]}
      onPress={onPress} disabled={disabled} activeOpacity={0.8}>
      {icon && <Ionicons name={icon} size={small ? 16 : 20} color={outline ? color : '#fff'} />}
      <Text style={[s.btnText, small && { fontSize: 13 }, outline && { color }]}> {label}</Text>
    </TouchableOpacity>
  );
}

// ---------- badges / chips ----------
export function Badge({ text, color = colors.primary, bg = colors.primaryLight }: {
  text: string; color?: string; bg?: string;
}) {
  return (
    <View style={[s.badge, { backgroundColor: bg }]}>
      <Text style={[s.badgeText, { color }]}>{text}</Text>
    </View>
  );
}
export function Chip({ label, active, onPress, color = colors.primary }: {
  label: string; active?: boolean; onPress?: () => void; color?: string;
}) {
  return (
    <TouchableOpacity
      style={[s.chip, active && { backgroundColor: color, borderColor: color }]}
      onPress={onPress}>
      <Text style={[s.chipText, active && { color: '#fff' }]}>{label}</Text>
    </TouchableOpacity>
  );
}

// ---------- form ----------
export function Field({ label, value, onChange, placeholder, keyboard, multiline, secure }: {
  label: string; value: string; onChange: (v: string) => void;
  placeholder?: string; keyboard?: 'default' | 'numeric' | 'decimal-pad' | 'email-address';
  multiline?: boolean; secure?: boolean;
}) {
  return (
    <View style={{ marginBottom: 12 }}>
      <Text style={s.fieldLabel}>{label}</Text>
      <TextInput
        style={[s.input, multiline && { minHeight: 70, textAlignVertical: 'top' }]}
        value={value} onChangeText={onChange} placeholder={placeholder}
        keyboardType={keyboard ?? 'default'} multiline={multiline} secureTextEntry={secure}
        placeholderTextColor={colors.muted} />
    </View>
  );
}

// ---------- picker (modal list) ----------
export function Picker({ label, value, options, onSelect, placeholder = 'Select…', renderOption }: {
  label?: string; value?: string | null; options: { id: string; label: string; sub?: string }[];
  onSelect: (id: string, opt: any) => void; placeholder?: string;
  renderOption?: (o: any) => React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const selected = options.find(o => o.id === value);
  return (
    <View style={{ marginBottom: 12 }}>
      {label && <Text style={s.fieldLabel}>{label}</Text>}
      <TouchableOpacity style={s.picker} onPress={() => setOpen(true)}>
        <Text style={selected ? s.pickerText : { color: colors.muted }}>
          {selected ? selected.label : placeholder}
        </Text>
        <Ionicons name="chevron-down" size={18} color={colors.muted} />
      </TouchableOpacity>
      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <TouchableOpacity style={s.modalBg} activeOpacity={1} onPress={() => setOpen(false)}>
          <View style={s.modalSheet}>
            <View style={s.modalHead}>
              <Text style={s.modalTitle}>{label ?? 'Select'}</Text>
              <TouchableOpacity onPress={() => setOpen(false)}>
                <Ionicons name="close" size={24} color={colors.text} />
              </TouchableOpacity>
            </View>
            <FlatList
              data={options}
              keyExtractor={o => o.id}
              renderItem={({ item }) => (
                <TouchableOpacity style={s.optRow} onPress={() => { onSelect(item.id, item); setOpen(false); }}>
                  {renderOption ? renderOption(item) : (
                    <View>
                      <Text style={s.optText}>{item.label}</Text>
                      {item.sub ? <Text style={s.muted}>{item.sub}</Text> : null}
                    </View>
                  )}
                  {item.id === value && <Ionicons name="checkmark" size={20} color={colors.primary} />}
                </TouchableOpacity>
              )}
            />
          </View>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}

// ---------- list row ----------
export function ListRow({ title, sub, right, onPress, icon, iconColor = colors.primary }: {
  title: string; sub?: string; right?: React.ReactNode; onPress?: () => void;
  icon?: keyof typeof Ionicons.glyphMap; iconColor?: string;
}) {
  return (
    <TouchableOpacity style={s.rowCard} onPress={onPress} disabled={!onPress} activeOpacity={0.7}>
      {icon && (
        <View style={[s.rowIcon, { backgroundColor: colors.primaryLight }]}>
          <Ionicons name={icon} size={20} color={iconColor} />
        </View>
      )}
      <View style={{ flex: 1 }}>
        <Text style={s.rowTitle} numberOfLines={1}>{title}</Text>
        {sub ? <Text style={s.muted} numberOfLines={1}>{sub}</Text> : null}
      </View>
      {right}
      {onPress && <Ionicons name="chevron-forward" size={18} color={colors.muted} />}
    </TouchableOpacity>
  );
}

export function Empty({ text = 'Nothing here yet' }: { text?: string }) {
  return (
    <View style={{ alignItems: 'center', paddingVertical: 40 }}>
      <Ionicons name="file-tray-outline" size={40} color={colors.muted} />
      <Muted style={{ marginTop: 8 }}>{text}</Muted>
    </View>
  );
}
export function Loading() {
  return <ActivityIndicator size="large" color={colors.primary} style={{ marginTop: 40 }} />;
}
export function ErrorBox({ text }: { text?: string | null }) {
  if (!text) return null;
  return (
    <View style={s.errBox}>
      <Ionicons name="alert-circle" size={18} color={colors.red} />
      <Text style={{ color: colors.red, flex: 1, marginLeft: 6 }}>{text}</Text>
    </View>
  );
}

// ---------- stat card ----------
export function Stat({ label, value, icon, color = colors.primary, onPress }: {
  label: string; value: string; icon?: keyof typeof Ionicons.glyphMap;
  color?: string; onPress?: () => void;
}) {
  return (
    <TouchableOpacity style={s.stat} onPress={onPress} disabled={!onPress} activeOpacity={0.8}>
      {icon && (
        <View style={[s.statIcon, { backgroundColor: color + '18' }]}>
          <Ionicons name={icon} size={18} color={color} />
        </View>
      )}
      <Text style={s.statValue} numberOfLines={1}>{value}</Text>
      <Text style={s.statLabel} numberOfLines={1}>{label}</Text>
    </TouchableOpacity>
  );
}

// ---------- app header (title + optional back + settings gear) ----------
export function AppHeader({ title, sub, onBack, right }: {
  title: string; sub?: string; onBack?: boolean | (() => void); right?: React.ReactNode;
}) {
  const nav = useNavigation<any>();
  const showBack = onBack !== undefined && onBack !== false;
  const backFn = typeof onBack === 'function' ? onBack : () => nav.goBack();
  return (
    <View style={h.wrap}>
      <View style={h.row}>
        {showBack ? (
          <TouchableOpacity onPress={backFn} style={h.iconBtn}>
            <Ionicons name="arrow-back" size={22} color={colors.text} />
          </TouchableOpacity>
        ) : null}
        <View style={{ flex: 1 }}>
          <Text style={h.title}>{title}</Text>
          {sub ? <Text style={h.sub}>{sub}</Text> : null}
        </View>
        {right}
        <TouchableOpacity style={h.iconBtn} onPress={() => nav.navigate('Settings')}>
          <Ionicons name="settings-outline" size={22} color={colors.text} />
        </TouchableOpacity>
      </View>
    </View>
  );
}
const h = StyleSheet.create({
  wrap: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 6 },
  row: { flexDirection: 'row', alignItems: 'center' },
  iconBtn: { width: 38, height: 38, borderRadius: 10, alignItems: 'center',
    justifyContent: 'center', backgroundColor: colors.card, marginRight: 8,
    borderWidth: 1, borderColor: colors.border },
  title: { fontSize: 20, fontWeight: '800', color: colors.text },
  sub: { fontSize: 12, color: colors.muted, marginTop: 1 },
});

// ---------- confirm dialog ----------
export function Confirm({ visible, title, message, confirmLabel = 'Delete',
  onConfirm, onCancel }: {
  visible: boolean; title: string; message?: string; confirmLabel?: string;
  onConfirm: () => void; onCancel: () => void;
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View style={cf.bg}>
        <View style={cf.box}>
          <Text style={cf.title}>{title}</Text>
          {message ? <Text style={cf.msg}>{message}</Text> : null}
          <View style={{ flexDirection: 'row', marginTop: 14 }}>
            <TouchableOpacity style={[cf.btn, { backgroundColor: colors.border, marginRight: 10 }]}
              onPress={onCancel}>
              <Text style={{ color: colors.text, fontWeight: '700' }}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[cf.btn, { backgroundColor: colors.red, flex: 1 }]}
              onPress={onConfirm}>
              <Text style={{ color: '#fff', fontWeight: '700' }}>{confirmLabel}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}
const cf = StyleSheet.create({
  bg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center', padding: 30 },
  box: { backgroundColor: colors.card, borderRadius: 16, padding: 18, width: '100%', maxWidth: 360 },
  title: { fontSize: 17, fontWeight: '800', color: colors.text },
  msg: { fontSize: 14, color: colors.muted, marginTop: 6, lineHeight: 20 },
  btn: { paddingVertical: 12, paddingHorizontal: 18, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
});

// re-exports for convenience
export { money, num, fmtQty };

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  pad: { padding: 16 },
  card: { backgroundColor: colors.card, borderRadius: 14, padding: 14, marginBottom: 12,
    shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 2 },
  title: { fontSize: 20, fontWeight: '800', color: colors.text },
  section: { fontSize: 15, fontWeight: '700', color: colors.primaryDark, marginTop: 8, marginBottom: 8, textTransform: 'uppercase', letterSpacing: 0.4 },
  muted: { color: colors.muted, fontSize: 13 },
  btn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    paddingVertical: 13, paddingHorizontal: 18, borderRadius: 12, marginBottom: 8 },
  btnSmall: { paddingVertical: 8, paddingHorizontal: 12, borderRadius: 9, marginBottom: 0 },
  btnText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  badgeText: { fontSize: 11, fontWeight: '700' },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, borderWidth: 1,
    borderColor: colors.border, backgroundColor: colors.card, marginRight: 8, marginBottom: 8 },
  chipText: { fontSize: 13, fontWeight: '600', color: colors.text },
  fieldLabel: { fontSize: 13, fontWeight: '600', color: colors.text, marginBottom: 5 },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingHorizontal: 12,
    paddingVertical: 11, fontSize: 15, backgroundColor: colors.card, color: colors.text },
  picker: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingHorizontal: 12,
    paddingVertical: 12, backgroundColor: colors.card },
  pickerText: { fontSize: 15, color: colors.text },
  modalBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  modalSheet: { backgroundColor: colors.bg, borderTopLeftRadius: 20, borderTopRightRadius: 20,
    maxHeight: '70%', paddingBottom: 30 },
  modalHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    padding: 16, borderBottomWidth: 1, borderBottomColor: colors.border },
  modalTitle: { fontSize: 17, fontWeight: '700', color: colors.text },
  optRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    padding: 14, borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: colors.card },
  optText: { fontSize: 15, color: colors.text, fontWeight: '600' },
  rowCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.card,
    borderRadius: 12, padding: 12, marginBottom: 8 },
  rowIcon: { width: 38, height: 38, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  rowTitle: { fontSize: 15, fontWeight: '700', color: colors.text },
  errBox: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.redBg,
    borderRadius: 10, padding: 10, marginBottom: 10 },
  stat: { backgroundColor: colors.card, borderRadius: 14, padding: 12, marginBottom: 10,
    flexBasis: '48%', flexGrow: 1, shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  statIcon: { width: 30, height: 30, borderRadius: 8, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  statValue: { fontSize: 16, fontWeight: '800', color: colors.text },
  statLabel: { fontSize: 11, color: colors.muted, marginTop: 2 },
});
