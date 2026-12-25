<script setup>
// The result of an upload once the review screen has closed (ARCHITECTURE.md section 5, "By result"): uploaded, uploaded but
// different from what was reviewed, uploaded but not checked, or sent back to editing because roads changed on OSM.
// OSM text is plain text only (rule 13).
import { computed } from 'vue';
import { state, actions } from '../store/app-state.js';
import { WEB } from '../osm/server.js';

const SHOWN = ['done', 'different', 'unchecked', 'stale'];
const up = computed(() => (SHOWN.includes(state.upload.value?.status) ? state.upload.value : null));
const link = computed(() => (up.value?.changeset > 0 ? `${WEB}/changeset/${up.value.changeset}` : ''));
const TITLE = {
  done: 'Tersimpan di OSM',
  different: 'Tersimpan, tetapi berbeda',
  unchecked: 'Tersimpan, belum diperiksa',
  stale: 'Jalan berubah di OSM',
};
function keepCopy() {
  const url = URL.createObjectURL(new Blob([up.value.copy], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `rajutrute-salinan-${up.value.changeset}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
</script>

<template>
  <v-dialog :model-value="!!up" max-width="480" persistent>
    <v-card v-if="up" :title="TITLE[up.status]">
      <v-card-text>
        <template v-if="up.status === 'done'">
          <p>Semua perubahan tersimpan{{ up.late ? '' : ' dan sudah dicocokkan dengan yang Anda tinjau' }}.</p>
          <p v-if="up.late" class="text-caption mt-1">
            Sambungan sempat terputus, tetapi OSM sudah menyimpannya. Jangan unggah lagi.
          </p>
        </template>
        <template v-else-if="up.status === 'different'">
          <v-alert type="error" variant="tonal" density="compact" class="mb-2">
            OSM menyimpan sesuatu yang berbeda dari yang Anda tinjau. Periksa elemen ini di OSM:
          </v-alert>
          <div v-for="k in up.different" :key="k" class="text-caption"><code>{{ k }}</code></div>
          <p class="text-caption mt-2">Simpan salinan perubahan Anda untuk dibandingkan.</p>
        </template>
        <p v-else-if="up.status === 'unchecked'">Tersimpan di OSM, tetapi hasilnya belum bisa dicocokkan. Buka changeset untuk memeriksa.</p>
        <template v-else>
          <p>Tidak ada yang diunggah.</p>
          <template v-if="up.ways.length">
            <p class="mt-2">Jalan berikut berubah di OSM sejak dimuat, misalnya dipotong:</p>
            <div v-for="k in up.ways" :key="k" class="text-caption"><code>{{ k }}</code></div>
            <p class="mt-2">Versi baru sudah dimuat. Periksa celah pada rute, lalu tinjau lagi.</p>
          </template>
          <template v-if="up.gone?.length">
            <p class="mt-2">Jalan berikut sudah dihapus di OSM oleh orang lain:</p>
            <div v-for="k in up.gone" :key="k" class="text-caption"><code>{{ k }}</code></div>
            <p class="mt-2">Hapus jalan itu dari rute dengan mengetuknya, lalu tinjau lagi.</p>
          </template>
        </template>
        <p v-if="state.server === 'dev'" class="text-caption text-medium-emphasis mt-2">Server uji: tidak mengubah peta OSM yang sebenarnya.</p>
      </v-card-text>
      <v-card-actions>
        <v-btn v-if="link" :href="link" target="_blank" rel="noopener noreferrer" variant="text">Buka changeset {{ up.changeset }}</v-btn>
        <v-btn v-if="up.copy" variant="text" @click="keepCopy()">Unduh salinan</v-btn>
        <v-spacer />
        <v-btn color="primary" variant="flat" @click="actions.closeUpload()">Tutup</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>
