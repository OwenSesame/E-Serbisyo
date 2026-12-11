<script setup>
import { ref, watch } from 'vue'
import axios from 'axios'

const props = defineProps({
  isOpen: {
    type: Boolean,
    default: false
  },
  orNumber: {
    type: String,
    default: ''
  },
  requestId: {
    type: [String, Number],
    default: null
  },
  mode: {
    type: String,
    default: 'preview'
  }
})

const emit = defineEmits(['close', 'finalize'])

const receiptData = ref(null)
const loading = ref(false)
watch(() => [props.isOpen, props.requestId], async ([open, id], _, onCleanup) => {
  receiptData.value = null
  if (!open || !id) return
  const controller = new AbortController()
  onCleanup(() => controller.abort())
  loading.value = true
  try {
    const res = await axios.get(`/api/staff/receipt/${id}`, { signal: controller.signal })
    if (!controller.signal.aborted) receiptData.value = res.data
  } catch (err) {
    if (!controller.signal.aborted) console.error(err)
  } finally {
    if (!controller.signal.aborted) loading.value = false
  }
}, { immediate: true })

const printSlip = () => {
  window.print()
}
</script>

<template>
  <Teleport to="body">
  <div v-if="isOpen" class="receipt-overlay fixed inset-0 bg-black/50 flex justify-center items-center z-[1050]">
    <div class="bg-white p-8 rounded-xl w-[450px] max-w-[90vw] shadow-2xl printable-receipt-slip">
      <div v-if="loading" class="text-center p-10 text-gray-500 font-semibold">
        Loading Receipt...
      </div>
      
      <div v-else-if="receiptData">
        <div class="text-center border-b-2 border-dashed border-gray-300 pb-4 mb-4">
          <h2 class="m-0 text-gray-900 text-2xl tracking-wide uppercase font-bold">Official Receipt</h2>
          <p class="mt-1 mb-0 text-gray-500 text-sm">Barangay Fortune, Marikina City</p>
          <p class="mt-0.5 mb-0 text-gray-400 text-xs">Official E-Serbisyo Transaction Slip</p>
        </div>
        
        <div class="flex justify-between mb-3">
          <span class="text-gray-500 text-sm">Date:</span>
          <span class="text-gray-900 text-sm font-bold">{{ new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }) }}</span>
        </div>
        <div class="flex justify-between mb-3">
          <span class="text-gray-500 text-sm">OR Number:</span>
          <span class="text-green-600 text-base font-bold tracking-wide">{{ orNumber || receiptData.or_number || 'N/A' }}</span>
        </div>
        <div class="flex justify-between mb-3">
          <span class="text-gray-500 text-sm">Resident / Applicant:</span>
          <div class="text-right">
            <span class="text-gray-900 text-sm font-bold block">{{ receiptData.first_name }} {{ receiptData.last_name }}</span>
            <span v-if="receiptData.requested_for_others && receiptData.requested_for_name" class="text-purple-700 text-xs font-semibold block">
              (For: {{ receiptData.requested_for_name }})
            </span>
          </div>
        </div>
        <div class="flex justify-between mb-3">
          <span class="text-gray-500 text-sm">Document:</span>
          <span class="text-gray-900 text-sm font-bold">{{ receiptData.doc_name }}</span>
        </div>
        
        <div class="border-t-2 border-dashed border-gray-300 pt-4 mt-4 flex justify-between items-center">
          <span class="text-gray-900 text-base font-bold">TOTAL AMOUNT:</span>
          <span class="text-gray-900 text-lg font-bold">₱{{ receiptData.base_fee || '0.00' }}</span>
        </div>

        <div class="text-center mt-6 pt-3 border-t border-gray-100">
          <p class="m-0 text-gray-500 text-xs">Processed By: <b>{{ receiptData.staff_name || 'Front Desk Staff' }}</b></p>
          <p class="mt-1 mb-0 text-gray-400 text-[10px]">Thank you for transacting with Barangay Fortune.</p>
        </div>
        
        <div class="no-print flex gap-3 justify-center mt-6">
          <template v-if="mode === 'preview'">
            <button @click="emit('close')" class="px-4 py-2 bg-gray-100 text-gray-600 rounded-lg font-bold hover:bg-gray-200 transition">Cancel</button>
            <button @click="printSlip" class="px-4 py-2 bg-blue-500 text-white rounded-lg font-bold hover:bg-blue-600 transition">🖨️ Print Slip</button>
            <button @click="emit('finalize')" class="px-4 py-2 bg-emerald-500 text-white rounded-lg font-bold hover:bg-emerald-600 transition flex-1">Finalize & Release</button>
          </template>
          <template v-else>
            <button @click="printSlip" class="px-5 py-2 bg-blue-500 text-white rounded-lg font-bold hover:bg-blue-600 transition flex-1">🖨️ Print Slip</button>
            <button @click="emit('close')" class="px-5 py-2 bg-gray-500 text-white rounded-lg font-bold hover:bg-gray-600 transition flex-1">Close</button>
          </template>
        </div>
      </div>

      <div v-else class="text-center p-10 text-red-500">
        Error: Could not load receipt details.
        <div class="no-print mt-5">
          <button @click="emit('close')" class="px-4 py-2 bg-gray-100 text-gray-600 rounded-lg hover:bg-gray-200 transition">Close</button>
        </div>
      </div>
    </div>
  </div>
  </Teleport>
</template>

<style>
@media print {
  body:has(> .receipt-overlay) > :not(.receipt-overlay) { display: none !important; }
  .receipt-overlay { position: static; display: block; background: white; }
  .printable-receipt-slip {
    width: 380px !important;
    max-width: 100% !important;
    margin: 0 auto !important;
    padding: 24px !important;
    box-shadow: none !important;
    border: 2px dashed #334155 !important;
    background: white !important;
    color: black !important;
  }
  .receipt-overlay .no-print {
    display: none !important;
  }
}
</style>
