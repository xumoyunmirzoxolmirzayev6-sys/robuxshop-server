import fs from 'fs'; import path from 'path';
const TOKEN = process.env.TG_BOT_TOKEN, CHAT = String(process.env.TG_CHAT_ID || '');
export const enabled = !!(TOKEN && CHAT);
const api = (m, body) => fetch(`https://api.telegram.org/bot${TOKEN}/${m}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());
const caption = o => `🆕 Buyurtma #${o.id}\n👤 ${o.robloxName}\n💎 ${o.robux} Robux — ${o.price.toLocaleString('ru-RU')} so'm\n✈️ ${o.telegram || '-'}\n🎟 ${o.gamepass || '-'}`;

export async function notifyOrder(o, uploadsDir) {
  if (!enabled) return;
  try {
    const fd = new FormData();
    fd.append('chat_id', CHAT); fd.append('caption', caption(o));
    fd.append('reply_markup', JSON.stringify({ inline_keyboard: [[{ text: '✅ Tasdiqlash', callback_data: 'ap:' + o.id }, { text: '❌ Rad etish', callback_data: 'rj:' + o.id }]] }));
    fd.append('photo', new Blob([fs.readFileSync(path.join(uploadsDir, path.basename(o.receipt)))]), 'chek.jpg');
    await fetch(`https://api.telegram.orfirebase init hostingg/bot${TOKEN}/sendPhoto`, { method: 'POST', body: fd });
  } catch (e) { console.error('Telegram xato:', e.message); }
}

// Admin Telegram tugmalarini bosganda statusni yangilaydi (long polling)
export async function startPolling(setStatus) {
  if (!enabled) return console.log('Telegram o‘chiq (TG_BOT_TOKEN / TG_CHAT_ID yo‘q)');
  console.log('Telegram bildirishnoma yoqildi');
  let offset = 0;
  for (;;) {
    try {
      const r = await api('getUpdates', { offset, timeout: 30, allowed_updates: ['callback_query'] });
      for (const u of r.result || []) {
        offset = u.update_id + 1; const q = u.callback_query; if (!q) continue;
        if (String(q.message?.chat?.id) !== CHAT) continue;
        const [act, id] = q.data.split(':'); const status = act === 'ap' ? 'approved' : 'rejected';
        const o = setStatus(id, status, status === 'rejected' ? 'Chek tasdiqlanmadi' : '');
        await api('answerCallbackQuery', { callback_query_id: q.id, text: o ? 'Bajarildi' : 'Topilmadi' });
        if (o) await api('editMessageCaption', { chat_id: CHAT, message_id: q.message.message_id, caption: caption(o) + `\n\n${status === 'approved' ? '✅ TASDIQLANDI' : '❌ RAD ETILDI'}` });
      }
    } catch (e) { await new Promise(r => setTimeout(r, 5000)); }
  }
}
