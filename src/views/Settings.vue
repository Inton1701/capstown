<template>
  <div>
    <label>Signal Strength:</label>
    <span v-if="signalStrength !== null">{{ signalStrength }} dBm</span>
    <span v-else>Loading…</span>
  </div>
  <div>
    <button @click="executeTestSMS">Send Test SMS</button>
    <p v-if="testSmsStatus">{{ testSmsStatus }}</p>
    <p v-if="testSmsError" class="error">{{ testSmsError }}</p>
  </div>
</template>

<script setup lang="js">
import { ref, onMounted } from 'vue'
import axios from 'axios'

const signalStrength = ref(null)
const testSmsStatus   = ref('')
const testSmsError    = ref('')

async function getSignalStrength() {
  try {
    const { data } = await axios.get('http://192.168.1.3:5000/api/modem/status')
    signalStrength.value = data.signalStrength
  } catch (err) {
    console.error('Error fetching signal strength', err)
  }
}

async function executeTestSMS() {
  testSmsError.value = ''
  testSmsStatus.value = ''
  try {
    await axios.post('http://192.168.1.3:5000/api/sms/test', {
      phoneNumber: phoneNumber.value,
      testType:    testType.value
    })
    testSmsStatus.value = 'Test SMS sent'
  } catch (error) {
    console.error('Error sending test SMS:', error)
    testSmsError.value = error.response?.data?.message || error.message
  }
}

onMounted(() => {
  getSignalStrength()
})
</script>