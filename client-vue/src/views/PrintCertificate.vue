<script setup>
import { barangay, city, locality } from '../locality'
import { ref, onMounted, computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import axios from 'axios'
import { useToast } from '../composables/useToast'

const route = useRoute()
const router = useRouter()
const toast = useToast()
const docData = ref(null)
const isLoading = ref(true)

const id = route.params.id
const today = computed(() => {
  return new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })
})

const fetchDocData = async () => {
  try {
    const response = await axios.get(`/api/staff/print-data/${id}`)
    docData.value = response.data
  } catch (error) {
    console.error("Error fetching document data", error)
    toast.error("Failed to load document data.")
  } finally {
    isLoading.value = false
  }
}

onMounted(() => {
  fetchDocData()
})

const handlePrint = async () => {
  window.print()
  if (!['Waiting for Printing', 'Ready to Print'].includes(docData.value?.status)) return
  if (!window.confirm('Did the document print successfully? Confirm to mark it ready for pickup.')) return
  try {
    const staffId = localStorage.getItem('userId')
    await axios.put(`/api/staff/update-status/${id}`, {
      status: 'Ready for Pickup', 
      official_id: staffId 
    })
    docData.value.status = 'Ready for Pickup'
  } catch (error) {
    console.error("Failed to update status", error)
    toast.error("Failed to update status automatically.")
  }
}

const handleBack = () => {
  if (window.history.length > 2) {
    window.history.back()
  } else {
    router.push('/')
  }
}
</script>

<template>
  <div class="print-page bg-gray-200 min-h-screen py-10 px-5 font-serif">
    
    <div v-if="isLoading" class="text-center mt-12 font-sans font-medium text-gray-500">
      Loading Document...
    </div>

    <div v-else-if="!docData" class="text-center p-6">Document unavailable. <button @click="handleBack">Back to queue</button></div>
    <template v-else>
      <div class="no-print max-w-[800px] mx-auto mb-5 flex justify-between bg-white px-5 py-4 rounded-lg shadow-sm font-sans">
        <button 
          @click="handleBack" 
          class="px-5 py-2.5 bg-gray-500 hover:bg-gray-600 text-white border-none rounded-md cursor-pointer font-bold transition-colors shadow-sm text-sm"
        >
          ⬅ Back to Queue
        </button>
        <button 
          @click="handlePrint" 
          class="px-5 py-2.5 bg-brand-blue hover:bg-brand-light-blue text-white border-none rounded-md cursor-pointer font-bold text-base transition-colors shadow-sm"
        >
          🖨️ Print Official Document
        </button>
      </div>

      <article class="certificate-sheet" :class="{ compact: (docData.purpose?.length || 0) + (docData.addres_street?.length || 0) + (docData.doc_name?.length || 0) > 155 }">
        <header class="certificate-letterhead">
          <p>Republic of the Philippines</p>
          <p>{{ city }}</p>
          <h2>{{ barangay }}</h2>
        </header>
        <h1 class="certificate-title">{{ docData.doc_name }}</h1>
        <div class="certificate-body">
          <p><strong>TO WHOM IT MAY CONCERN:</strong></p>
          <template v-if="docData.requested_for_others && docData.requested_for_name">
            <p>
              This is to certify that <strong>{{ docData.requested_for_name }}</strong> is a bona fide resident of 
              {{ locality }}.
            </p>
            <p>
              Based on the records of this office, the aforementioned individual has no derogatory record 
              and is known to be a person of good moral character in the community.
            </p>
            <p>
              This certification is being issued upon the request of <strong>{{ docData.first_name }} {{ docData.middle_name ? docData.middle_name + ' ' : '' }}{{ docData.last_name }}</strong> (authorized representative) for <strong>{{ docData.purpose || 'whatever legal purpose it may serve' }}</strong>.
            </p>
          </template>
          <template v-else>
            <p>
              This is to certify that <strong>{{ docData.first_name }} {{ docData.middle_name ? docData.middle_name + ' ' : '' }}{{ docData.last_name }}</strong>, 
              <template v-if="docData.civil_status"><strong>{{ docData.civil_status }}</strong>, </template> is a bona fide resident of
              <template v-if="docData.addres_street"><strong>{{ docData.addres_street }}</strong>,</template> {{ locality }}.
            </p>
            <p>
              Based on the records of this office, the aforementioned individual has no derogatory record 
              and is known to be a person of good moral character in the community.
            </p>
            <p>
              This certification is being issued upon the request of the interested party for <strong>{{ docData.purpose || 'whatever legal purpose it may serve' }}</strong>.
            </p>
          </template>
          <p class="certificate-issued">
            Issued this <strong>{{ today }}</strong> at {{ locality }}.
          </p>
        </div>

        <div class="certificate-signature">
          <p v-if="docData.captain_name"><strong>{{ docData.captain_name }}</strong></p>
          <p>Punong Barangay</p>
        </div>

        <footer class="certificate-footer">
          <p>Document fee: ₱{{ docData.base_fee }}</p>
          <p>Not Valid Without Official Dry Seal</p>
        </footer>
      </article>
    </template>
  </div>
</template>

<style>
.certificate-sheet {
  box-sizing: border-box;
  max-width: 210mm;
  display: flex;
  flex-direction: column;
  min-height: 296mm;
  margin: 0 auto;
  padding: 18mm clamp(18px, 6vw, 24mm);
  background: white;
  color: #18212b;
  font: 12pt/1.75 Georgia, "Times New Roman", serif;
  overflow-wrap: anywhere;
  box-shadow: 0 3px 18px #18212b26;
}
.certificate-sheet p { margin: 0; }
.certificate-letterhead {
  border-bottom: 3px double #314252;
  padding-bottom: 6mm;
  text-align: center;
  font-size: 10.5pt;
}
.certificate-letterhead h2 {
  margin: 2mm 0 0;
  font: bold 15pt/1.3 Georgia, serif;
  letter-spacing: .09em;
  text-transform: uppercase;
}
.certificate-title {
  margin: 13mm 0;
  font: bold 21pt/1.2 Georgia, serif;
  text-align: center;
  text-transform: uppercase;
  letter-spacing: .045em;
}
.certificate-body p { margin-bottom: 6mm; orphans: 3; widows: 3; }
.certificate-body p:first-child { font-size: 10.5pt; letter-spacing: .045em; }
.certificate-body .certificate-issued { margin-top: 9mm; margin-bottom: 0; }
.certificate-body {
  display: flex;
  flex-direction: column;
  flex-grow: 1;
  justify-content: space-between;
  padding-bottom: 22mm;
}
.certificate-signature {
  width: min(65mm, 100%);
  flex-grow: 1;
  margin: 0 0 0 auto;
  padding-top: 2mm;
  border-top: 1px solid;
  text-align: center;
  font-size: 11pt;
  break-inside: avoid;
}
.certificate-signature strong { text-transform: uppercase; }
.certificate-footer {
  border-top: 1px solid #a4acb3;
  margin-top: 14mm;
  padding-top: 3mm;
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 2mm 6mm;
  font-size: 9pt;
  break-inside: avoid;
}
@media screen and (max-width: 640px) {
  .print-page { padding: .75rem; }
  .print-page .no-print { flex-wrap: wrap; gap: .75rem; }
  .certificate-sheet { min-height: auto; padding: 2rem 1rem; }
  .certificate-title { font-size: 1.35rem; margin: 2rem 0; }
}
@media print {
  .certificate-sheet.compact { font-size: 11pt; line-height: 1.5; }
  .compact .certificate-title { margin: 8mm 0; font-size: 18pt; }
  .compact .certificate-body p { margin-bottom: 4mm; }
  @page certificate { size: A4; margin: 0; }
  .print-page { page: certificate; min-height: 0; background: white; padding: 0; margin: 0; }
  .print-page .no-print { display: none !important; }
  .certificate-sheet {
    max-width: none;
    margin: 0;
    padding: 18mm 24mm;
    box-shadow: none;
    box-decoration-break: clone;
    -webkit-box-decoration-break: clone;
  }
}
</style>
