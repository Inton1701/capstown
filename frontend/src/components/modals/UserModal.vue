<template>
  <div v-if="show" class="modal fade show d-block" tabindex="-1">
    <div class="modal-dialog modal-lg">
      <div class="modal-content">
        <div class="modal-header">
          <h5 class="modal-title">
            {{ isEditing ? 'Edit User' : 'Add New User' }}
          </h5>
          <button type="button" class="btn-close" @click="$emit('close')"></button>
        </div>
        <div class="modal-body">
          <form @submit.prevent="handleSubmit">
            <div class="row g-3">
              <div class="col-md-6">
                <label class="form-label">Username</label>
                <input 
                  type="text" 
                  v-model="formData.username" 
                  class="form-control" 
                  :readonly="isEditing"
                  required
                >
              </div>
              <div class="col-md-6">
                <label class="form-label">Display Name</label>
                <input type="text" v-model="formData.displayName" class="form-control" required>
              </div>
              <div class="col-md-6">
                <label class="form-label">Email</label>
                <input type="email" v-model="formData.email" class="form-control" required>
              </div>
              <div class="col-md-6">
                <label class="form-label">Role</label>
                <select v-model="formData.role" class="form-select" @change="updatePermissions">
                  <option value="user">User</option>
                  <option value="admin">Admin</option>
                  <option value="viewer">Viewer</option>
                </select>
              </div>
              
              <!-- Permissions -->
              <div class="col-12">
                <h6>Permissions</h6>
                <div class="row g-2">
                  <div class="col-md-6" v-for="(value, key) in formData.permissions" :key="key">
                    <div class="form-check">
                      <input 
                        class="form-check-input" 
                        type="checkbox" 
                        v-model="formData.permissions[key]"
                        :disabled="formData.role === 'admin'"
                        :id="`perm-${key}`"
                      >
                      <label class="form-check-label" :for="`perm-${key}`">
                        {{ formatPermissionName(key) }}
                      </label>
                    </div>
                  </div>
                </div>
              </div>
              
              <!-- Credentials (for new users) -->
              <div v-if="!isEditing" class="col-12">
                <h6>Initial Credentials</h6>
                <div class="row g-3">
                  <div class="col-md-4">
                    <label class="form-label">PIN Code (4 digits)</label>
                    <input type="password" v-model="formData.pinCode" class="form-control" maxlength="4" pattern="\d{4}">
                  </div>
                  <div class="col-md-8">
                    <label class="form-label">Password (optional)</label>
                    <input type="password" v-model="formData.password" class="form-control">
                  </div>
                </div>
              </div>

              <div class="col-12">
                <div class="form-check">
                  <input class="form-check-input" type="checkbox" v-model="formData.isActive" id="user-active">
                  <label class="form-check-label" for="user-active">
                    Active User
                  </label>
                </div>
              </div>
            </div>
          </form>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" @click="$emit('close')">Cancel</button>
          <button type="button" class="btn btn-primary" @click="handleSubmit">
            {{ isEditing ? 'Update User' : 'Create User' }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, watch, defineEmits, defineProps } from 'vue'

const props = defineProps({
  show: Boolean,
  user: Object,
  isEditing: Boolean
})

const emit = defineEmits(['save', 'close'])

const formData = ref({
  username: '',
  displayName: '',
  email: '',
  role: 'user',
  permissions: {
    canViewDashboard: true,
    canControlActuators: true,
    canModifySettings: false,
    canManageUsers: false,
    canAccessAnalytics: true,
    canExportData: false
  },
  isActive: true,
  pinCode: '',
  password: ''
})

// Watch for user prop changes
watch(() => props.user, (newUser) => {
  if (newUser && Object.keys(newUser).length > 0) {
    formData.value = {
      ...formData.value,
      ...newUser,
      permissions: { ...formData.value.permissions, ...newUser.permissions }
    }
  } else {
    // Reset form for new user
    formData.value = {
      username: '',
      displayName: '',
      email: '',
      role: 'user',
      permissions: {
        canViewDashboard: true,
        canControlActuators: true,
        canModifySettings: false,
        canManageUsers: false,
        canAccessAnalytics: true,
        canExportData: false
      },
      isActive: true,
      pinCode: '',
      password: ''
    }
  }
}, { immediate: true })

const updatePermissions = () => {
  if (formData.value.role === 'admin') {
    formData.value.permissions = {
      canViewDashboard: true,
      canControlActuators: true,
      canModifySettings: true,
      canManageUsers: true,
      canAccessAnalytics: true,
      canExportData: true
    }
  } else if (formData.value.role === 'viewer') {
    formData.value.permissions = {
      canViewDashboard: true,
      canControlActuators: false,
      canModifySettings: false,
      canManageUsers: false,
      canAccessAnalytics: true,
      canExportData: false
    }
  }
}

const formatPermissionName = (permission) => {
  return permission
    .replace(/([A-Z])/g, ' $1')
    .replace(/^./, str => str.toUpperCase())
    .replace('can', '')
    .trim()
}

const handleSubmit = () => {
  emit('save', formData.value)
}
</script>

<style scoped>
.modal {
  background: rgba(0, 0, 0, 0.5);
}

.modal-content {
  background: var(--card-bg);
  border: 1px solid var(--border-color);
  color: var(--text-color);
}

.modal-header {
  border-bottom: 1px solid var(--border-color);
}

.modal-footer {
  border-top: 1px solid var(--border-color);
}

.form-control, .form-select {
  background: var(--card-bg);
  border: 1px solid var(--border-color);
  color: var(--text-color);
}

.form-control:focus, .form-select:focus {
  border-color: var(--accent-color);
  box-shadow: 0 0 0 0.2rem rgba(64, 145, 108, 0.25);
}

.form-check-input:checked {
  background-color: var(--accent-color);
  border-color: var(--accent-color);
}

.btn-close {
  filter: var(--btn-close-filter);
}

/* Dark mode adjustments */
.dark-mode .modal-content {
  background: var(--card-bg);
  border-color: var(--border-color);
}

.dark-mode .form-control,
.dark-mode .form-select {
  background: var(--card-bg);
  border-color: var(--border-color);
  color: var(--text-color);
}
</style>
