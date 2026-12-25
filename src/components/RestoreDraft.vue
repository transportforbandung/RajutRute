<script setup>
// Drafts saved at an earlier visit and never uploaded (ARCHITECTURE.md section 3, "Browser storage"): offered once at the
// start. Continue one, download it as .osc, or delete it after a confirmation; a draft is never deleted silently.
// After a restore: what OSM changed meanwhile. Route names are OSM text: plain text only (rule 13).
import { computed, ref } from 'vue';
import { state, actions } from '../store/app-state.js';

const later = ref(false);
const asking = ref(null); // id whose deletion is being confirmed
const busy = ref(null);
const failed = ref('');
const list = computed(() => state.savedDrafts.value);
const res = computed(() => state.restoring.value);
const show = computed(() => (res.value && res.value.status !== 'loading') || (!later.value && list.value.length > 0) || res.value?.status === 'loading');
const when = (t) => new Date(t).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
const title = (x) => x.name || (x.route ? `Rute ${x.route.split('/')[1]}` : 'Perubahan di mode Fasilitas');

async function osc(id) {
  busy.value = id;
  failed.value = '';
  try {
    const { name, text } = await actions.savedOsc(id);
    const url = URL.createObjectURL(new Blob([text], { type: 'application/xml' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch {
    failed.value = 'Berkas gagal dibuat.';
  } finally {
    busy.value = null;
  }
}
async function restore(id) {
  busy.value = id;
  await actions.restoreSaved(id);
  busy.value = null;
}
async function discard(id) {
  await actions.discardSaved(id);
  asking.value = null;
}
function close() {
  if (res.value) actions.closeRestoring();
  else later.value = true;
}
</script>

<template>
  <v-dialog :model-value="show" max-width="520" persistent scrollable>
    <!-- the result of a restore -->
    <v-card v-if="res && res.status === 'done'" title="Draf dipulihkan">
      <v-card-text>
        <v-alert v-if="res.pending" type="warning" variant="tonal" density="compact" class="mb-2">
          Unggahan draf ini terputus sebelum hasilnya diketahui, jadi mungkin sudah tersimpan di OSM. Di layar tinjau, ketuk
          "Periksa di OSM" dulu. Jangan unggah lagi sebelum itu.
        </v-alert>
        <p v-if="res.failed">OSM tidak bisa dihubungi, jadi versi terbaru belum diperiksa. Layar tinjau akan memeriksanya sebelum mengunggah.</p>
        <p v-else-if="!res.conflicts.length && !res.gone.length">Tidak ada yang berubah di OSM sejak draf ini disimpan.</p>
        <template v-if="res.conflicts.length">
          <p>Elemen berikut sudah diubah orang lain di OSM sejak draf ini disimpan. Tinjau perubahan untuk memilih versi OSM.</p>
          <div v-for="k in res.conflicts" :key="k" class="text-caption"><code>{{ k }}</code></div>
        </template>
        <template v-if="res.gone.length">
          <p class="mt-2">Elemen berikut sudah dihapus di OSM. Unggahan akan ditolak sampai perubahan padanya dibuang.</p>
          <div v-for="k in res.gone" :key="k" class="text-caption"><code>{{ k }}</code></div>
        </template>
      </v-card-text>
      <v-card-actions>
        <v-spacer />
        <v-btn color="primary" variant="flat" @click="close()">Tutup</v-btn>
      </v-card-actions>
    </v-card>
    <!-- a draft this version cannot read -->
    <v-card v-else-if="res && res.status === 'format'" title="Draf tidak bisa dipulihkan">
      <v-card-text>
        Draf ini dibuat oleh versi RajutRute lain atau rusak. Unduh sebagai .osc untuk dibuka di JOSM, atau buang dari daftar.
        <v-alert v-if="failed" type="error" variant="tonal" density="compact" class="mt-2">{{ failed }}</v-alert>
      </v-card-text>
      <v-card-actions>
        <v-btn variant="text" :loading="busy === res.id" @click="osc(res.id)">Unduh .osc</v-btn>
        <v-spacer />
        <v-btn color="primary" variant="flat" @click="close()">Tutup</v-btn>
      </v-card-actions>
    </v-card>
    <v-card v-else-if="res && res.status === 'loading'" title="Memulihkan draf">
      <v-card-text class="d-flex align-center ga-3">
        <v-progress-circular indeterminate size="20" width="2" />
        Memeriksa versi terbaru di OSM…
      </v-card-text>
    </v-card>
    <!-- the drafts to offer -->
    <v-card v-else title="Draf belum diunggah">
      <v-card-text>
        <p class="mb-2">Perubahan berikut dari kunjungan sebelumnya tersimpan di peramban ini dan belum diunggah ke OSM.</p>
        <p v-if="state.hasChanges.value" class="text-caption mb-2">Unggah atau buang perubahan yang sedang dibuka dulu untuk memulihkan draf lain.</p>
        <v-alert v-if="failed" type="error" variant="tonal" density="compact" class="mb-2">{{ failed }}</v-alert>
        <v-sheet v-for="x in list" :key="x.id" border rounded class="pa-3 mb-2">
          <div class="text-subtitle-2 text-wrap">{{ title(x) }}</div>
          <div class="text-caption text-medium-emphasis">{{ x.count }} perubahan, disimpan {{ when(x.savedAt) }}</div>
          <div v-if="x.pending" class="text-caption text-warning">Unggahan terakhir terputus: mungkin sudah tersimpan di OSM.</div>
          <v-alert v-if="asking === x.id" type="warning" variant="tonal" density="compact" class="mt-2">
            Buang draf ini? Perubahan di dalamnya hilang dan tidak bisa dikembalikan.
            <div class="d-flex justify-end ga-2 mt-2">
              <v-btn size="small" variant="text" @click="asking = null">Batal</v-btn>
              <v-btn size="small" color="error" variant="flat" @click="discard(x.id)">Buang</v-btn>
            </div>
          </v-alert>
          <div v-else class="d-flex flex-wrap ga-2 mt-2">
            <v-btn size="small" color="primary" variant="flat" :disabled="state.hasChanges.value || !!busy" :loading="busy === x.id" @click="restore(x.id)">Pulihkan</v-btn>
            <v-btn size="small" variant="text" :disabled="!!busy" @click="osc(x.id)">Unduh .osc</v-btn>
            <v-btn size="small" variant="text" color="error" :disabled="!!busy" @click="asking = x.id">Buang</v-btn>
          </div>
        </v-sheet>
        <p class="text-caption text-medium-emphasis">Dengan "Nanti saja", draf tetap tersimpan untuk kunjungan berikutnya.</p>
      </v-card-text>
      <v-card-actions>
        <v-spacer />
        <v-btn variant="text" @click="close()">Nanti saja</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>
