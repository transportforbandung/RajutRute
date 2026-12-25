<script setup>
// Review screen (build order step 8, DEBRIEF 4 "Upload" 5-6). Shows the frozen copy taken by openReview(), never the live draft:
// editing, undo and map taps are locked while it is open. "Unduh .osc" makes a file for JOSM in the browser.
// Step 9: login (popup, only from a tap), the comment, and "Unggah": actions.uploadReview() seals this copy and sends it.
// OSM text is shown as plain text only (rule 13).
import { ref, computed, onBeforeUnmount } from 'vue';
import { useDisplay } from 'vuetify';
import { mdiArrowLeft, mdiDownload, mdiUpload, mdiOpenInNew, mdiAlertOutline, mdiAccountCircleOutline } from '@mdi/js';
import { loginErrorText } from './labels.js';
import { state, actions, fromDraft } from '../store/app-state.js';
import { WEB } from '../osm/server.js';
import { destinationOnly } from '../core/road-access.js';
import { commentOk } from '../core/upload-guard.js';

const r = computed(() => state.review.value);
const s = computed(() => (r.value?.status === 'ready' ? r.value.summary : null));
const comment = ref('');
const { mdAndUp } = useDisplay();
const size = computed(() => (mdAndUp.value ? 'default' : 'small'));

const GROUPS = {
  route: 'Rute ini',
  'other-route': 'Rute lain yang ikut berubah',
  master: 'route_master',
  'stop-area': 'Area halte (stop_area)',
  restriction: 'Larangan belok',
  relation: 'Relasi lain',
  road: 'Jalan',
  'stop-position': 'Titik henti',
  platform: 'Halte dan platform',
  station: 'Stasiun',
  facility: 'Fasilitas dan pintu masuk',
  building: 'Bangunan',
  node: 'Titik lain',
};
// [Owner, 2026-12-25] green = new, yellow = changed, red = removed: on the element and on every line under it
const ACTION = { create: ['Baru', 'success'], modify: ['Diubah', 'warning'], delete: ['Dihapus', 'error'] };
const TONE = { add: 'text-success', chg: 'text-warning', del: 'text-error' };
// and a sign, so the kind of change does not depend on colour alone
const SIGN = { add: '+', chg: '•', del: '-' };
const groups = computed(() => {
  const out = [];
  for (const item of s.value?.items ?? []) {
    const last = out.at(-1);
    if (last?.kind === item.kind) last.items.push(item);
    else out.push({ kind: item.kind, title: GROUPS[item.kind], items: [item] });
  }
  return out;
});
const others = computed(() => (s.value?.items ?? []).filter((i) => i.type === 'relation' && i.kind !== 'route').length);

// member keys as names: pieces of one road with the same name are counted, not repeated
const names = fromDraft((d) => (keys) => {
  const n = new Map();
  for (const k of keys) {
    const t = d.get(k)?.tags || {};
    const what = t.public_transport === 'platform' ? ' (platform)' : t.public_transport === 'stop_position' ? ' (titik henti)' : '';
    const x = (t.name || t.ref || k) + what;
    n.set(x, (n.get(x) || 0) + 1);
  }
  return [...n].map(([x, c]) => (c > 1 ? `${x} (${c})` : x)).join(', ');
});
/** Every change of one element as lines { text, tone }: all of them, nothing cut off. */
function lines(i) {
  const out = [];
  const add = (text, tone) => out.push({ text, tone });
  const m = i.members;
  if (m) {
    if (m.roadsAdded.length) add(`Jalan ditambahkan: ${names.value(m.roadsAdded)}`, 'add');
    if (m.roadsRemoved.length) add(`Jalan dihapus dari relasi: ${names.value(m.roadsRemoved)}`, 'del');
    if (m.stopsAdded.length) add(`Halte atau titik henti ditambahkan: ${names.value(m.stopsAdded)}`, 'add');
    if (m.stopsRemoved.length) add(`Halte atau titik henti dihapus dari relasi: ${names.value(m.stopsRemoved)}`, 'del');
    if (m.othersAdded.length) add(`Anggota lain ditambahkan: ${names.value(m.othersAdded)}`, 'add');
    if (m.othersRemoved.length) add(`Anggota lain dihapus dari relasi: ${names.value(m.othersRemoved)}`, 'del');
    if (m.reordered) add('Urutan anggota diubah', 'chg');
    if (m.roles) add('Peran anggota diubah', 'chg');
  }
  const n = i.nodes;
  if (n) {
    if (n.split) add(`Dipotong: ${n.before} → ${n.after} titik`, 'chg');
    else if (i.action === 'create') add(`${n.after} titik`, 'add');
    else if (n.before !== n.after) add(`${i.kind === 'building' ? 'Titik di dinding bangunan' : 'Titik di jalan'}: ${n.before} → ${n.after}${i.kind === 'building' ? ' (bentuk tetap)' : ''}`, 'chg');
  }
  if (i.moved) add('Dipindahkan', 'chg');
  const t = i.tags;
  for (const [k, a, b] of t.changed) add(`${k}: ${a} → ${b}`, 'chg');
  for (const [k, v] of t.added) add(`${k} = ${v}`, 'add');
  if (i.action !== 'delete') for (const [k, v] of t.removed) add(`${k} (${v})`, 'del');
  if (!out.length && i.action === 'modify') add('Diubah karena perubahan lain', 'chg');
  return out;
}
const link = (i) => (i.id > 0 ? `${WEB}/${i.type}/${i.id}` : '');

// roads added to a route that are only for reaching places on them (access=destination): offered, but worth a second look
const destination = fromDraft((d) => (items) => {
  const out = new Set();
  for (const i of items ?? []) {
    if (i.type !== 'relation' || !i.members?.roadsAdded.length) continue;
    const rt = d.get(i.key)?.tags || {};
    for (const k of i.members.roadsAdded) {
      const t = d.get(k)?.tags;
      if (t && destinationOnly(t, rt)) out.add(t.name || t.ref || k);
    }
  }
  return [...out];
});
const relName = fromDraft((d) => (id) => {
  const t = d.get(`relation/${id}`)?.tags || {};
  return t.name || t.ref || `relation/${id}`;
});
const stationName = (k) => state.buttons.value.find((b) => `${b.station.type}/${b.station.id}` === k)?.station.tags?.name || k;

// ===== login and upload =====
const acc = computed(() => state.account.value);
const up = computed(() => state.upload.value);
const busy = computed(() => !!up.value?.busy);
const locked = computed(() => busy.value || up.value?.status === 'unknown');
const SERVER_NAME = state.server === 'dev' ? 'server uji (master.apis.dev.openstreetmap.org)' : 'OpenStreetMap';
// the same rule seal() applies, so the user hears about it here and not as "tidak bisa disegel" after tapping Unggah
const commentBad = computed(() => !commentOk(comment.value.trim()));
const canUpload = computed(
  () => !!s.value && !r.value.problems.length && acc.value.status === 'in' && !!comment.value.trim() && !commentBad.value && !locked.value,
);
const loginError = computed(() => loginErrorText(acc.value.error));
const FAILED = {
  login: 'Login berakhir. Masuk lagi, lalu unggah.',
  forbidden: 'OSM menolak: akun ini tidak boleh menyunting.',
  busy: 'OSM sedang sibuk. Coba lagi sebentar lagi.',
  'rate-limit': 'Batas unggahan per jam untuk akun OSM Anda telah tercapai. Draf perubahan tetap disimpan di perangkat ini untuk beberapa saat. Coba unggah lagi sekitar satu jam dari sekarang.',
  network: 'Tidak tersambung ke OSM. Tidak ada yang terkirim.',
  invalid: 'Perubahan ini tidak bisa disegel.',
  conflict: 'OSM menolak unggahan karena bentrok dengan data di OSM. Tidak ada yang tersimpan.',
  'not-allowed': 'Mengunggah ke server OSM utama tidak diizinkan dari alamat ini.',
};
const failedText = computed(() => (up.value?.status === 'failed' ? FAILED[up.value.kind] ?? 'Unggahan ditolak OSM.' : ''));
const now = ref(Date.now());
const timer = setInterval(() => (now.value = Date.now()), 1000);
onBeforeUnmount(() => clearInterval(timer));
const waitLeft = computed(() => (up.value?.status === 'unknown' ? Math.max(0, Math.ceil((up.value.since + 60_000 - now.value) / 1000)) : 0));
const send = () => actions.uploadReview(comment.value);

const saving = ref(false);
const failed = ref('');
async function download() {
  saving.value = true;
  failed.value = '';
  try {
    const { name, text } = await actions.exportOsc();
    const url = URL.createObjectURL(new Blob([text], { type: 'application/xml' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch {
    failed.value = 'Berkas gagal dibuat.';
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div v-if="r" class="d-flex flex-column h-100">
    <div class="pa-4 pb-2 flex-shrink-0">
      <div class="d-flex align-center">
        <v-btn :icon="mdiArrowLeft" size="small" variant="text" aria-label="Kembali mengedit" title="Kembali mengedit" :disabled="locked" @click="actions.closeReview()" />
        <div class="text-h6 ml-1">Tinjau perubahan</div>
      </div>
      <div v-if="s" class="text-body-2 mt-1">
        <span class="text-success">{{ s.counts.create }} baru</span>, <span class="text-warning">{{ s.counts.modify }} diubah</span>,
        <span class="text-error">{{ s.counts.delete }} dihapus</span>
        <template v-if="others">, juga mengubah {{ others }} relasi lain</template>
      </div>
      <p class="text-caption text-medium-emphasis mt-1">Selama meninjau, perubahan dikunci. Kembali mengedit untuk mengubah lagi.</p>
    </div>

    <div class="flex-grow-1 overflow-y-auto px-4">
      <template v-if="r.status === 'conflict'">
        <v-alert type="error" variant="tonal" density="compact" class="mb-2">
          {{ up?.status === 'conflict' ? 'OSM menolak unggahan: ' : '' }}Ada versi lebih baru di OSM. Tidak ada yang ditimpa.
          Pakai versi OSM untuk tiap elemen di bawah, lalu ulangi perubahan Anda di atasnya.
        </v-alert>
        <v-list density="compact" class="py-0">
          <v-list-item v-for="k in r.conflicts" :key="k" class="px-0">
            <div class="d-flex align-center ga-2">
              <code class="text-body-2">{{ k }}</code>
              <v-spacer />
              <v-btn size="small" variant="tonal" @click="actions.acceptTheirs(k)">Pakai versi OSM</v-btn>
            </div>
          </v-list-item>
        </v-list>
      </template>
      <template v-if="s">
        <v-alert v-if="r.problems.length" type="error" variant="tonal" density="compact" class="mb-2">
          Perubahan ini belum bisa disimpan:
          <div v-for="p in r.problems" :key="p" class="text-caption"><code>{{ p }}</code></div>
        </v-alert>
        <v-alert v-if="s.big" type="warning" variant="tonal" density="compact" class="mb-2" :icon="mdiAlertOutline">
          Perubahan besar: {{ r.change.length }} elemen. Periksa baik-baik sebelum mengunggah.
        </v-alert>
        <v-alert v-if="destination(s.items).length" type="warning" variant="tonal" density="compact" class="mb-2">
          Jalan ini hanya untuk tujuan (access=destination), bukan untuk dilewati: {{ destination(s.items).join(', ') }}. Pastikan rute memang lewat sini.
        </v-alert>
        <v-alert v-if="r.checks.length" type="warning" variant="tonal" density="compact" class="mb-2">
          Periksa urutan jalan setelah dipotong: {{ r.checks.map((id) => relName(id)).join(', ') }}
        </v-alert>
        <v-alert v-if="r.chooseAgain.length" type="warning" variant="tonal" density="compact" class="mb-2">
          Pilih lagi titik henti dan platform di: {{ r.chooseAgain.map(stationName).join(', ') }}
        </v-alert>

        <v-list density="compact" class="py-0">
          <template v-for="g in groups" :key="g.kind">
            <v-list-subheader>{{ g.title }} ({{ g.items.length }})</v-list-subheader>
            <v-list-item v-for="i in g.items" :key="i.key" class="px-0">
              <div class="d-flex align-center ga-2">
                <v-chip size="small" label class="flex-shrink-0" :color="ACTION[i.action][1]">{{ ACTION[i.action][0] }}</v-chip>
                <span class="text-body-2 font-weight-medium text-truncate">{{ i.name || i.key }}</span>
                <v-spacer />
                <v-btn
                  v-if="link(i)"
                  :href="link(i)"
                  target="_blank"
                  rel="noopener noreferrer"
                  :icon="mdiOpenInNew"
                  size="x-small"
                  variant="text"
                  :aria-label="`Lihat ${i.key} di OSM`"
                  title="Lihat di OSM"
                />
              </div>
              <div class="text-caption text-medium-emphasis">{{ i.key }}<template v-if="i.version">, versi {{ i.version }}</template></div>
              <div v-for="(l, n) in lines(i)" :key="n" class="text-caption text-break" :class="TONE[l.tone]">{{ SIGN[l.tone] }} {{ l.text }}</div>
            </v-list-item>
          </template>
        </v-list>
      </template>
      <v-textarea
        v-model="comment"
        label="Komentar perubahan"
        hint="Dipakai saat mengunggah: jelaskan apa yang diubah."
        rows="1"
        auto-grow
        counter="255"
        maxlength="255"
        :error-messages="commentBad ? 'Komentar memuat karakter tersembunyi yang tidak bisa dikirim. Hapus, lalu ketik ulang.' : []"
        density="compact"
        class="mt-2"
        variant="outlined"
        :disabled="locked"
      />
      <template v-if="s">
        <v-alert v-if="!state.canWrite" type="info" variant="tonal" density="compact" class="mb-2">
          Halaman ini hanya membaca server OSM utama. Mengunggah hanya dari situs RajutRute yang sudah terbit. Berkas .osc bisa dibuka di JOSM.
        </v-alert>
        <v-alert v-else-if="!state.hasApp" type="info" variant="tonal" density="compact" class="mb-2">
          Login ke {{ SERVER_NAME }} belum disiapkan. Berkas .osc bisa dibuka di JOSM.
        </v-alert>
        <template v-else>
          <div class="text-caption text-medium-emphasis">Diunggah ke {{ SERVER_NAME }}</div>
          <div class="d-flex align-center flex-wrap ga-2 my-1">
            <v-icon :icon="mdiAccountCircleOutline" size="small" />
            <template v-if="acc.status === 'in'">
              <span class="text-body-2">Masuk sebagai <strong>{{ acc.name }}</strong></span>
              <v-btn size="small" variant="text" :disabled="locked" @click="actions.logout()">Keluar</v-btn>
            </template>
            <template v-else-if="acc.status === 'logging-in'">
              <v-progress-circular indeterminate size="16" width="2" />
              <span class="text-body-2">Menunggu jendela login OSM… Jika jendela itu tertutup sebelum selesai, tekan Batal.</span>
              <v-btn size="small" variant="text" @click="actions.cancelLogin()">Batal</v-btn>
            </template>
            <template v-else>
              <span class="text-body-2">Belum masuk</span>
              <v-btn size="small" color="primary" variant="tonal" @click="actions.login()">Masuk ke OSM</v-btn>
            </template>
          </div>
          <v-alert v-if="loginError" type="warning" variant="tonal" density="compact" class="mb-2">{{ loginError }}</v-alert>
          <v-checkbox
            v-if="acc.status === 'in'"
            :model-value="state.keepLogin.value"
            label="Tetap masuk di perangkat ini (7 hari)"
            density="compact"
            hide-details
            :disabled="locked"
            @update:model-value="actions.setKeepLogin($event)"
          />
          <p v-if="acc.status === 'in' && !comment.trim()" class="text-caption text-medium-emphasis">Tulis komentar dulu sebelum mengunggah.</p>
        </template>
      </template>

      <v-alert v-if="up?.status === 'checking'" type="info" variant="tonal" density="compact" class="my-2">Memeriksa jalan yang ditambahkan…</v-alert>
      <v-alert v-if="up?.status === 'sending'" type="info" variant="tonal" density="compact" class="my-2">
        Mengunggah… Jangan tutup halaman ini.
      </v-alert>
      <v-alert v-if="failedText" type="error" variant="tonal" density="compact" class="my-2">
        {{ failedText }}
        <div v-if="up.message" class="text-caption text-break">{{ up.message }}</div>
      </v-alert>
      <v-alert v-if="up?.status === 'unknown' || up?.status === 'searching'" type="warning" variant="tonal" density="compact" class="my-2">
        Sambungan terputus saat mengunggah. Belum diketahui apakah perubahan sudah tersimpan, jadi jangan unggah lagi.
        Tunggu satu menit, lalu periksa.
        <div v-if="up.message" class="text-caption text-break">{{ up.message }}</div>
        <div class="mt-2">
          <v-btn size="small" variant="tonal" :loading="up.status === 'searching'" :disabled="waitLeft > 0" @click="actions.searchUpload()">
            {{ waitLeft > 0 ? `Periksa (${waitLeft} dtk)` : 'Periksa di OSM' }}
          </v-btn>
        </div>
      </v-alert>
      <v-alert v-if="up?.status === 'not-saved'" type="info" variant="tonal" density="compact" class="my-2">
        Perubahan belum tersimpan di OSM. Anda boleh mengunggah lagi.
      </v-alert>
      <div class="mb-4" />
    </div>

    <div class="pa-4 pt-2 flex-shrink-0 border-t">
      <v-alert v-if="failed" type="error" variant="tonal" density="compact" class="mb-2">{{ failed }}</v-alert>
      <div class="d-flex flex-wrap ga-2">
        <v-btn
          :prepend-icon="mdiDownload"
          color="primary"
          variant="tonal"
          :size="size"
          :loading="saving"
          :disabled="!s || !!r.problems.length"
          @click="download()"
        >
          Unduh .osc
        </v-btn>
        <v-btn
          v-if="state.canWrite && state.hasApp"
          :prepend-icon="mdiUpload"
          color="primary"
          variant="flat"
          :size="size"
          :loading="busy"
          :disabled="!canUpload"
          @click="send()"
        >
          Unggah ke OSM
        </v-btn>
        <v-btn variant="text" :size="size" :disabled="locked" @click="actions.closeReview()">Kembali mengedit</v-btn>
      </div>
    </div>
  </div>
</template>
