<script setup>
// Open a route by relation id or OSM link (build order step 2). Read only. Turns the store's error kinds into Indonesian text.
import { WEB, SERVER } from '../osm/server.js';
import { ref, computed } from 'vue';
import { mdiMapSearchOutline, mdiOpenInNew } from '@mdi/js';
import { parseRelationRef } from '../core/route-ref.js';
import { state, actions } from '../store/app-state.js';

const text = ref('');
const inputError = ref('');

const INPUT = {
  empty: 'Isi ID relasi atau tautan OSM.',
  'not-relation': 'Itu titik atau jalan, bukan relasi. Masukkan relasi rute.',
  // the same number is another relation on the other server: opening it would edit the wrong route
  'other-server':
    SERVER === 'dev'
      ? 'Tautan ini dari server OSM utama, tetapi aplikasi ini memakai server uji. Nomor yang sama di sini adalah relasi lain.'
      : 'Tautan ini dari server uji OSM, tetapi aplikasi ini memakai server OSM utama. Nomor yang sama di sini adalah relasi lain.',
  invalid: 'Gunakan ID relasi (angka) atau tautan openstreetmap.org/relation/…',
};

const opening = computed(() => state.opening.value);
const loading = computed(() => opening.value?.status === 'loading');

const errorText = computed(() => {
  const o = opening.value;
  if (o?.status !== 'error') return '';
  const e = o.error;
  switch (e.kind) {
    case 'missing':
      return `Relasi ${o.id} tidak ditemukan di OSM.`;
    case 'deleted':
      return `Relasi ${o.id} sudah dihapus di OSM.`;
    case 'busy':
    case 'rate-limit':
      return 'Server OSM sedang sibuk. Coba lagi sebentar lagi.';
    case 'network':
      return 'Tidak bisa terhubung ke OSM. Periksa koneksi internet, lalu coba lagi.';
    case 'forbidden':
      return 'OSM menolak permintaan ini.';
    case 'invalid':
      return 'Data dari OSM tidak bisa dibaca.';
    case 'not-transit':
      return `Relasi ${o.id} adalah rute ${e.route}, bukan rute angkutan umum.`;
    case 'not-ptv2':
      return `Relasi ${o.id} memakai skema public_transport:version=${e.version}. Hanya rute PTv2 yang bisa dibuka.`;
    case 'no-mode':
      return `Relasi ${o.id} tidak punya tag route= (misalnya bus atau train), jadi tidak dibuka. Rute seperti ini sering sudah tidak aktif.`;
    case 'not-route':
      return e.type ? `Relasi ${o.id} bukan rute (type=${e.type}).` : `Relasi ${o.id} bukan rute (tidak ada tag type).`;
    case 'changes':
      return 'Draf masih punya perubahan. Unggah atau buang dulu.';
    default:
      return 'OSM menjawab dengan galat.';
  }
});
// OSM's own words, for the unexpected cases only: plain text
const errorDetail = computed(() => {
  const e = opening.value?.status === 'error' ? opening.value.error : null;
  return e && ['error', 'forbidden', 'invalid'].includes(e.kind) ? e.message : '';
});

async function open(id) {
  inputError.value = '';
  try {
    await actions.openRoute(id);
  } catch {
    inputError.value = 'Draf masih punya perubahan. Unggah atau buang dulu.';
  }
}
function submit() {
  const r = parseRelationRef(text.value);
  if (r.error || (r.server && r.server !== SERVER)) {
    inputError.value = INPUT[r.error ?? 'other-server'];
    return;
  }
  open(r.id);
}
const routeLabel = (r) => [r.ref, r.name].filter(Boolean).join(', ') || `Relasi ${r.id}`;
</script>

<template>
  <v-empty-state
    :icon="mdiMapSearchOutline"
    title="Buka rute"
    :text="`Masukkan ID relasi rute dari OpenStreetMap, atau tempel tautannya. ${!(state.canWrite && state.hasApp) ? 'Perubahan hanya ada di peramban ini dan tidak bisa diunggah dari alamat ini.' : state.storeOk.value ? 'Perubahan disimpan di peramban ini sampai diunggah.' : 'Peramban ini tidak bisa menyimpan draf: perubahan hilang jika tab ditutup.'}`"
  >
    <template #actions>
      <div class="w-100 text-start">
        <v-form @submit.prevent="submit">
          <v-text-field
            v-model="text"
            label="ID relasi atau tautan OSM"
            hint="Contoh: 4432958 atau openstreetmap.org/relation/4432958"
            persistent-hint
            :error-messages="inputError"
            :disabled="loading"
            inputmode="text"
            autocomplete="off"
            spellcheck="false"
            clearable
            @update:model-value="inputError = ''"
          />
          <v-btn type="submit" color="primary" variant="flat" block class="mt-4" :loading="loading">Buka</v-btn>
        </v-form>

        <v-alert
          v-if="errorText"
          type="error"
          variant="tonal"
          density="compact"
          class="mt-4"
          closable
          @click:close="actions.dismissOpening()"
        >
          {{ errorText }}
          <div v-if="errorDetail" class="text-caption mt-1 text-break">{{ errorDetail }}</div>
        </v-alert>

        <v-card v-if="opening?.status === 'master'" variant="tonal" class="mt-4">
          <v-card-item>
            <v-card-title class="text-wrap text-body-1">{{ opening.name || `Relasi ${opening.id}` }}</v-card-title>
            <v-card-subtitle class="text-wrap">Ini kumpulan rute (route_master). Pilih satu arah:</v-card-subtitle>
          </v-card-item>
          <v-list density="compact" bg-color="transparent">
            <v-list-item v-for="r in opening.routes" :key="r.id" @click="open(r.id)">
              <v-list-item-title class="text-wrap">{{ routeLabel(r) }}</v-list-item-title>
              <v-list-item-subtitle>relation/{{ r.id }}</v-list-item-subtitle>
            </v-list-item>
            <v-list-item v-if="!opening.routes.length" class="text-medium-emphasis">Tidak ada rute di dalamnya.</v-list-item>
          </v-list>
          <v-card-actions>
            <v-btn
              :href="`${WEB}/relation/${opening.id}`"
              target="_blank"
              rel="noopener noreferrer"
              :append-icon="mdiOpenInNew"
              size="small"
            >
              Lihat di OSM
            </v-btn>
            <v-spacer />
            <v-btn size="small" @click="actions.dismissOpening()">Tutup</v-btn>
          </v-card-actions>
        </v-card>

        <v-divider class="my-4" />
        <v-btn variant="text" block :disabled="loading" @click="actions.openSample()">Coba rute contoh (tanpa internet)</v-btn>
      </div>
    </template>
  </v-empty-state>
</template>
