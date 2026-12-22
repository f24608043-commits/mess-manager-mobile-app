import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Modal, TextInput, Image, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useQuery } from '../hooks';
import { all, get, listItems, listCategories, noteCreate, noteUpdate, noteDelete } from '../db';
import { useLang } from '../i18n';
import { colors, fmtDate, fmtDateTime, today } from '../theme';
import {
  Screen, Card, Row, Muted, SectionTitle, Chip, ListRow, Empty, Loading,
  Badge, Picker, Field, Btn, ErrorBox, Confirm, AppHeader, Title,
} from '../components';
import * as db from '../db';

const PRIORITIES = ['low', 'normal', 'high'];

export default function NotesScreen({ navigation }: any) {
  const { t } = useLang();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<string | null>(null);
  const [showDone, setShowDone] = useState(false);
  const [editing, setEditing] = useState<any | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [delId, setDelId] = useState<string | null>(null);

  const cats = useQuery<any[]>(() => listCategories('note'), []);
  const notes = useQuery<any[]>(() => {
    const params: any[] = [];
    let where = 'where 1=1';
    if (!showDone) where += ' and done=0';
    if (cat) { where += ' and category=?'; params.push(cat); }
    if (q) { where += ' and (title like ? or ifnull(body,\'\') like ?)'; params.push(`%${q}%`, `%${q}%`); }
    return all(`select * from notes ${where} order by pinned desc, created_at desc limit 400`, params);
  }, [q, cat, showDone]);

  const toggle = async (n: any, field: 'pinned' | 'done') => {
    await noteUpdate(n.id, { [field]: n[field] ? 0 : 1 });
  };

  return (
    <Screen style={{ backgroundColor: colors.blueBg }}>
      <AppHeader title={t('notes')} />
      <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 10 }}>
        <View style={s.search}>
          <Ionicons name="search" size={18} color={colors.muted} />
          <TextInput style={{ flex: 1, marginLeft: 8, fontSize: 15, color: colors.text }}
            placeholder={t('search')} placeholderTextColor={colors.muted}
            value={q} onChangeText={setQ} />
        </View>
        <TouchableOpacity style={s.addBtn} onPress={() => { setEditing(null); setShowForm(true); }}>
          <Ionicons name="add" size={22} color="#fff" />
        </TouchableOpacity>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        <Chip label={t('all')} active={!cat} onPress={() => setCat(null)} />
        {(cats.data ?? []).map((c: any) => (
          <Chip key={c.id} label={c.name} active={cat === c.id}
            onPress={() => setCat(cat === c.id ? null : c.id)} />
        ))}
        <Chip label={showDone ? 'Hide done' : 'Show done'} active={showDone}
          color={colors.primaryDark} onPress={() => setShowDone(!showDone)} />
      </View>

      {(notes.data ?? []).map(n => (
        <Card key={n.id} style={n.done ? { opacity: 0.55 } : undefined}>
          <Row style={{ justifyContent: 'space-between' }}>
            <View style={{ flex: 1 }}>
              <Row>
                {n.pinned ? <Ionicons name="pin" size={14} color={colors.orange} style={{ marginRight: 5 }} /> : null}
                <Text style={{ fontWeight: '800', color: colors.text, flex: 1 }} numberOfLines={1}>{n.title}</Text>
                {n.priority === 'high' && <Badge text="!" color="#fff" bg={colors.red} />}
              </Row>
              {n.body ? <Muted numberOfLines={3}>{n.body}</Muted> : null}
              <Muted style={{ marginTop: 4 }}>
                {fmtDate(n.created_at?.slice(0, 10))}
                {n.reminder_at ? ` · ⏰ ${fmtDateTime(n.reminder_at)}` : ''}
                {n.item_id ? ' · linked item' : ''}
              </Muted>
            </View>
          </Row>
          {n.photo_uri ? <Image source={{ uri: n.photo_uri }} style={s.photo} resizeMode="cover" /> : null}
          <View style={{ flexDirection: 'row', marginTop: 8 }}>
            <TouchableOpacity style={s.iconBtn} onPress={() => toggle(n, 'pinned')}>
              <Ionicons name={n.pinned ? 'pin' : 'pin-outline'} size={17}
                color={n.pinned ? colors.orange : colors.muted} />
            </TouchableOpacity>
            <TouchableOpacity style={s.iconBtn} onPress={() => toggle(n, 'done')}>
              <Ionicons name={n.done ? 'checkbox' : 'square-outline'} size={19}
                color={n.done ? colors.primary : colors.muted} />
            </TouchableOpacity>
            <TouchableOpacity style={s.iconBtn} onPress={() => { setEditing(n); setShowForm(true); }}>
              <Ionicons name="create-outline" size={17} color={colors.blue} />
            </TouchableOpacity>
            <TouchableOpacity style={s.iconBtn} onPress={() => setDelId(n.id)}>
              <Ionicons name="trash-outline" size={17} color={colors.red} />
            </TouchableOpacity>
          </View>
        </Card>
      ))}
      {!(notes.data ?? []).length && !notes.loading && <Empty text={t('empty')} />}

      {showForm && <NoteForm note={editing} onClose={() => { setShowForm(false); setEditing(null); }} />}
      <Confirm visible={!!delId} title="Delete note?" confirmLabel={t('delete')}
        onCancel={() => setDelId(null)}
        onConfirm={async () => { await noteDelete(delId!); setDelId(null); }} />
    </Screen>
  );
}

function NoteForm({ note, onClose }: { note: any | null; onClose: () => void }) {
  const { t } = useLang();
  const [f, setF] = useState({
    title: note?.title ?? '', body: note?.body ?? '', category: note?.category ?? 'ncat-general',
    priority: note?.priority ?? 'normal', item_id: note?.item_id ?? null as string | null,
    reminder_at: note?.reminder_at ? note.reminder_at.slice(0, 16).replace('T', ' ') : '',
    photo_uri: note?.photo_uri ?? null as string | null,
  });
  const [err, setErr] = useState('');
  const cats = useQuery<any[]>(() => listCategories('note'), []);
  const items = useQuery<any[]>(() => listItems(), []);

  const pickPhoto = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ quality: 0.6 });
    if (!res.canceled && res.assets?.[0]) setF(p => ({ ...p, photo_uri: res.assets[0].uri }));
  };

  const save = async () => {
    if (!f.title.trim()) { setErr('Title is required'); return; }
    let reminderIso: string | null = null;
    if (f.reminder_at.trim()) {
      try {
        const d = new Date(f.reminder_at.replace(' ', 'T'));
        if (isNaN(d.getTime())) {
          setErr('Invalid date format. Use YYYY-MM-DD HH:MM');
          return;
        }
        reminderIso = d.toISOString();
      } catch (e) {
        setErr('Invalid date format. Use YYYY-MM-DD HH:MM');
        return;
      }
    }
    const payload = {
      title: f.title.trim(), body: f.body || undefined, category: f.category,
      priority: f.priority, item_id: f.item_id ?? undefined,
      reminder_at: reminderIso ?? undefined, photo_uri: f.photo_uri ?? undefined,
      pinned: note?.pinned, done: note?.done,
    };
    try {
      if (note) await noteUpdate(note.id, payload);
      else await noteCreate(payload);
      onClose();
    } catch (e: any) { setErr(e?.message ?? 'Failed'); }
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={nf.wrap}>
      <View style={nf.sheet}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
          <Title size={17}>{note ? t('edit') : t('newNote')}</Title>
          <TouchableOpacity onPress={onClose}><Ionicons name="close" size={24} color={colors.text} /></TouchableOpacity>
        </View>
        <ScrollView keyboardShouldPersistTaps="handled">
          <ErrorBox text={err} />
          <Field label="Title *" value={f.title} onChange={v => setF(p => ({ ...p, title: v }))} />
          <Field label={t('notesLbl')} value={f.body} onChange={v => setF(p => ({ ...p, body: v }))} multiline />
          <Picker label={t('category')} value={f.category}
            options={(cats.data ?? []).map((c: any) => ({ id: c.id, label: c.name }))}
            onSelect={id => setF(p => ({ ...p, category: id }))} />
          <View style={{ marginBottom: 12 }}>
            <Text style={components.fieldLabelStyle}>Priority</Text>
            <View style={{ flexDirection: 'row' }}>
              {PRIORITIES.map(p => (
                <Chip key={p} label={p[0].toUpperCase() + p.slice(1)} active={f.priority === p}
                  color={p === 'high' ? colors.red : p === 'low' ? colors.muted : colors.primary}
                  onPress={() => setF(x => ({ ...x, priority: p }))} />
              ))}
            </View>
          </View>
          <Picker label="Linked ration item (optional)" value={f.item_id}
            options={(items.data ?? []).map((i: any) => ({ id: i.id, label: i.name }))}
            onSelect={id => setF(p => ({ ...p, item_id: id }))} placeholder="None" />
          <Field label="Reminder Date & Time" value={f.reminder_at}
            onChange={v => setF(p => ({ ...p, reminder_at: v }))}
            placeholder="Format: YYYY-MM-DD HH:MM (e.g., 2026-12-25 14:30)"
            keyboard="default" />
          {f.photo_uri ? (
            <Image source={{ uri: f.photo_uri }} style={s.photo} resizeMode="cover" />
          ) : null}
          <Btn outline label={f.photo_uri ? 'Change photo' : 'Add photo'} icon="image-outline"
            onPress={pickPhoto} />
          <Btn label={t('save')} icon="checkmark" onPress={save} />
        </ScrollView>
      </View>
      </View>
    </Modal>
  );
}

const components = { fieldLabelStyle: { fontSize: 13, fontWeight: '600', color: colors.text, marginBottom: 5 } as any };
const s = StyleSheet.create({
  search: { flex: 1, flexDirection: 'row', alignItems: 'center', backgroundColor: colors.card,
    borderRadius: 12, paddingHorizontal: 12, height: 44, borderWidth: 1, borderColor: colors.border },
  addBtn: { width: 44, height: 44, borderRadius: 12, backgroundColor: colors.primary,
    alignItems: 'center', justifyContent: 'center', marginLeft: 10 },
  iconBtn: { padding: 8, marginRight: 4 },
  photo: { width: '100%', height: 140, borderRadius: 10, marginTop: 8 },
});
const nf = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.bg, borderTopLeftRadius: 20, borderTopRightRadius: 20,
    padding: 16, maxHeight: '85%', paddingBottom: 30 },
});
