<template>
  <div class="settings-container">
    <div class="container py-4">
      <!-- Header -->
      <div class="settings-header mb-4">
        <div class="d-flex align-items-center justify-content-between">
          <div>
            <h2 class="mb-1">
              <i class="fas fa-cog me-2"></i>
              Settings
            </h2>
            <p class="text-muted mb-0">Configure your SMS settings and system preferences</p>
          </div>
        </div>
      </div>

      <div class="row g-4">
        <!-- Settings Navigation -->
        <div class="col-lg-3">
          <div class="settings-nav">
            <div class="nav nav-pills flex-column" role="tablist">
              <button 
                v-for="section in availableSections" 
                :key="section.id"
                class="nav-link text-start"
                :class="{ active: activeSection === section.id }"
                @click="activeSection = section.id"
              >
                <i :class="section.icon + ' me-2'"></i>
                {{ section.title }}
              </button>
            </div>
          </div>
        </div>

        <!-- Settings Content -->
        <div class="col-lg-9">
          <div class="settings-content">
            
            <!-- SMS Settings -->
            <div v-if="activeSection === 'sms'" class="settings-section">
              <h4 class="section-title">SMS Notification Settings</h4>
              
              <div class="sms-settings">
                <!-- SMS Service Status -->
                <div class="setting-item">
                  <div class="d-flex justify-content-between align-items-center">
                    <div>
                      <label class="form-label mb-1">SMS Service</label>
                      <small class="text-muted d-block">Enable SMS notifications for alerts and system messages</small>
                    </div>
                    <div class="switch-small">
                      <input 
                        type="checkbox" 
                        v-model="smsSettings.isActive" 
                        @change="updateSMSSettingsDebounced"
                        @click="$event.stopPropagation()"
                        :disabled="isUpdatingSMS"
                        id="smsServiceEnabled"
                      />
                      <span class="slider-small round" @click="!isUpdatingSMS && (smsSettings.isActive = !smsSettings.isActive, updateSMSSettingsDebounced())"></span>
                    </div>
                  </div>
                </div>

                <!-- SMS Configuration (shown when enabled) -->
                <div v-if="smsSettings.isActive" class="sms-configuration mt-4">
                  
                  <!-- Notification Types -->
                  <div class="setting-item">
                    <h5 class="mb-3">Notification Types</h5>
                    <div class="row g-3">
                      <div class="col-md-4">
                        <div class="notification-type-card">
                          <div class="d-flex justify-content-between align-items-center">
                            <div>
                              <div class="d-flex align-items-center mb-2">
                                <i class="fas fa-exclamation-triangle text-warning me-2"></i>
                                <strong>System Alerts</strong>
                              </div>
                              <small class="text-muted">Critical sensor readings and system warnings</small>
                            </div>
                            <div class="switch-small">
                              <input 
                                type="checkbox" 
                                v-model="smsSettings.alertsEnabled" 
                                @change="updateSMSSettingsDebounced" 
                                @click="$event.stopPropagation()"
                                :disabled="isUpdatingSMS"
                                id="smsAlertsEnabled"
                              />
                              <span class="slider-small round" @click="!isUpdatingSMS && (smsSettings.alertsEnabled = !smsSettings.alertsEnabled, updateSMSSettingsDebounced())"></span>
                            </div>
                          </div>
                        </div>
                      </div>
                      
                      <div class="col-md-4">
                        <div class="notification-type-card">
                          <div class="d-flex justify-content-between align-items-center">
                            <div>
                              <div class="d-flex align-items-center mb-2">
                                <i class="fas fa-cogs text-info me-2"></i>
                                <strong>Rule Notifications</strong>
                              </div>
                              <small class="text-muted">Automation rule triggers and executions</small>
                            </div>
                            <div class="switch-small">
                              <input 
                                type="checkbox" 
                                v-model="smsSettings.ruleNotificationsEnabled" 
                                @change="updateSMSSettingsDebounced" 
                                @click="$event.stopPropagation()"
                                :disabled="isUpdatingSMS"
                                id="smsRuleNotificationsEnabled"
                              />
                              <span class="slider-small round" @click="!isUpdatingSMS && (smsSettings.ruleNotificationsEnabled = !smsSettings.ruleNotificationsEnabled, updateSMSSettingsDebounced())"></span>
                            </div>
                          </div>
                        </div>
                      </div>
                      
                      <div class="col-md-4">
                        <div class="notification-type-card">
                          <div class="d-flex justify-content-between align-items-center">
                            <div>
                              <div class="d-flex align-items-center mb-2">
                                <i class="fas fa-reply text-primary me-2"></i>
                                <strong>SMS Commands</strong>
                              </div>
                              <small class="text-muted">Allow users to query system via SMS</small>
                            </div>
                            <div class="switch-small">
                              <input 
                                type="checkbox" 
                                v-model="smsSettings.userRepliesEnabled" 
                                @change="updateSMSSettingsDebounced" 
                                @click="$event.stopPropagation()"
                                :disabled="isUpdatingSMS"
                                id="smsUserRepliesEnabled"
                              />
                              <span class="slider-small round" @click="!isUpdatingSMS && (smsSettings.userRepliesEnabled = !smsSettings.userRepliesEnabled, updateSMSSettingsDebounced())"></span>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  <!-- Rate Limiting -->
                  <div class="setting-item">
                    <h5 class="mb-3">Rate Limiting</h5>
                    <div class="row g-3">
                      <div class="col-md-6">
                        <label class="form-label">Maximum SMS per Hour</label>
                        <input 
                          type="number" 
                          v-model.number="smsSettings.maxMessagesPerHour" 
                          class="form-control" 
                          min="1" 
                          max="100"
                          @blur="updateSMSSettingsDebounced"
                          :disabled="isUpdatingSMS"
                        >
                        <small class="text-muted">Limit to prevent excessive SMS charges</small>
                      </div>
                      <div class="col-md-6">
                        <label class="form-label">Retry Attempts</label>
                        <input 
                          type="number" 
                          v-model.number="smsSettings.retryAttempts" 
                          class="form-control" 
                          min="1" 
                          max="5"
                          @blur="updateSMSSettingsDebounced"
                          :disabled="isUpdatingSMS"
                        >
                        <small class="text-muted">Number of retry attempts for failed messages</small>
                      </div>
                    </div>
                  </div>

                  <!-- SIM Module Status -->
                  <div class="setting-item">
                    <h5 class="mb-3">SIM Module Status</h5>
                    <div class="row g-3">
                      <div class="col-md-6">
                        <div class="status-card">
                          <div class="status-label">Signal Strength</div>
                          <div class="status-value">
                            <div class="signal-strength">
                              <div class="signal-bars">
                                <div 
                                  v-for="i in 4" 
                                  :key="i"
                                  class="signal-bar"
                                  :class="{ active: i <= getSignalBars(smsSettings.simStatus?.signalStrength || -113) }"
                                ></div>
                              </div>
                              <span class="signal-text">{{ smsSettings.simStatus?.signalStrength ?? 0 }} dBm</span>
                            </div>
                          </div>
                        </div>
                      </div>
                      <div class="col-md-6">
                        <div class="status-card">
                          <div class="status-label">Network Status</div>
                          <div class="status-value">
                            <span class="badge" :class="getNetworkStatusColor(smsSettings.simStatus?.networkStatus)">
                              {{ formatNetworkStatus(smsSettings.simStatus?.networkStatus) }}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                    <div class="row g-3 mt-2">
                      <div class="col-12">
                        <div class="status-card">
                          <div class="status-label">Last Status Update</div>
                          <div class="status-value">
                            <small class="text-muted">
                              {{ smsSettings.simStatus?.lastUpdate ? formatMessageTime(smsSettings.simStatus.lastUpdate) : 'Never' }}
                            </small>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  <!-- Last Received SMS -->
                  <div class="status-row">
                    <div class="status-label">Last Received SMS</div>
                    <div class="status-value">
                      <small class="text-muted">
                        {{ smsSettings.simStatus?.lastReceived 
                            ? formatMessageTime(smsSettings.simStatus.lastReceived) 
                            : 'Never' }}
                      </small>
                    </div>
                  </div>

                  <!-- SMS Actions -->
                  <div class="setting-item">
                    <h5 class="mb-3">SMS Actions</h5>
                    <div class="row g-3">
                      <div class="col-md-3">
                        <button 
                          class="btn btn-primary w-100" 
                          @click="updateSMSSettings"
                          :disabled="isUpdatingSMS"
                        >
                          <i class="fas fa-save me-2"></i>
                          {{ isUpdatingSMS ? 'Saving...' : 'Save Settings' }}
                        </button>
                      </div>
                      <div class="col-md-3">
                        <button class="btn btn-outline-success w-100" @click="sendTestSMS" :disabled="isUpdatingSMS">
                          <i class="fas fa-paper-plane me-2"></i>
                          Send Test SMS
                        </button>
                      </div>
                      <div class="col-md-3">
                        <button class="btn btn-outline-info w-100" @click="viewSMSHistory" :disabled="isUpdatingSMS">
                          <i class="fas fa-history me-2"></i>
                          View SMS History
                        </button>
                      </div>
                      <div class="col-md-3">
                        <button class="btn btn-outline-primary w-100" @click="refreshSMSStatus" :disabled="isUpdatingSMS">
                          <i class="fas fa-sync-alt me-2"></i>
                          Refresh Status
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                <!-- SMS Disabled Message -->
                <div v-else class="alert alert-info mt-4">
                  <i class="fas fa-info-circle me-2"></i>
                  <strong>SMS Service Disabled:</strong> Enable SMS service to configure notification settings and view module status.
                </div>
              </div>
            </div>

            <!-- Notification Settings -->
            <div v-if="activeSection === 'notifications'" class="settings-section">
              <h4 class="section-title">Notification Settings</h4>
              
              <div class="notification-settings">
                <!-- Master Toggle -->
                <div class="setting-item">
                  <div class="d-flex justify-content-between align-items-center">
                    <div>
                      <label class="form-label mb-1">Enable Notifications</label>
                      <small class="text-muted d-block">Master switch for all notification types</small>
                    </div>
                    <div class="switch-small">
                      <input 
                        type="checkbox" 
                        v-model="notificationSettings.enabled" 
                        @change="updateNotificationSettings"
                        @click="$event.stopPropagation()"
                        :disabled="isUpdatingNotifications"
                        id="notificationsEnabled"
                      />
                      <span class="slider-small round" @click="toggleNotifications()"></span>
                    </div>
                  </div>
                </div>

                <!-- Notification Types -->
                <div v-if="notificationSettings.enabled" class="notification-configuration mt-4">
                  <div class="setting-item">
                    <h5 class="mb-3">Notification Types</h5>
                    <div class="row g-3">
                      <div class="col-md-6">
                        <div class="notification-type-card">
                          <div class="d-flex justify-content-between align-items-center">
                            <div>
                              <div class="d-flex align-items-center mb-2">
                                <i class="fas fa-thermometer-half text-primary me-2"></i>
                                <strong>Sensor Alerts</strong>
                              </div>
                              <small class="text-muted">Temperature, pH, EC readings</small>
                            </div>
                            <div class="switch-small">
                              <input 
                                type="checkbox" 
                                v-model="notificationSettings.types.sensor.enabled" 
                                @change="updateNotificationSettings"
                                @click="$event.stopPropagation()"
                                :disabled="isUpdatingNotifications"
                                id="sensorNotificationsEnabled"
                              />
                              <span class="slider-small round" @click="toggleSensorNotifications()"></span>
                            </div>
                          </div>
                        </div>
                      </div>
                      
                      <div class="col-md-6">
                        <div class="notification-type-card">
                          <div class="d-flex justify-content-between align-items-center">
                            <div>
                              <div class="d-flex align-items-center mb-2">
                                <i class="fas fa-server text-info me-2"></i>
                                <strong>System Alerts</strong>
                              </div>
                              <small class="text-muted">System status and errors</small>
                            </div>
                            <div class="switch-small">
                              <input 
                                type="checkbox" 
                                v-model="notificationSettings.types.system.enabled" 
                                @change="updateNotificationSettings"
                                @click="$event.stopPropagation()"
                                :disabled="isUpdatingNotifications"
                                id="systemNotificationsEnabled"
                              />
                              <span class="slider-small round" @click="toggleSystemNotifications()"></span>
                            </div>
                          </div>
                        </div>
                      </div>
                      
                      <div class="col-md-6">
                        <div class="notification-type-card">
                          <div class="d-flex justify-content-between align-items-center">
                            <div>
                              <div class="d-flex align-items-center mb-2">
                                <i class="fas fa-cogs text-success me-2"></i>
                                <strong>Automation</strong>
                              </div>
                              <small class="text-muted">Rule executions and failures</small>
                            </div>
                            <div class="switch-small">
                              <input 
                                type="checkbox" 
                                v-model="notificationSettings.types.automation.enabled" 
                                @change="updateNotificationSettings"
                                @click="$event.stopPropagation()"
                                :disabled="isUpdatingNotifications"
                                id="automationNotificationsEnabled"
                              />
                              <span class="slider-small round" @click="toggleAutomationNotifications()"></span>
                            </div>
                          </div>
                        </div>
                      </div>
                      
                      <div class="col-md-6">
                        <div class="notification-type-card">
                          <div class="d-flex justify-content-between align-items-center">
                            <div>
                              <div class="d-flex align-items-center mb-2">
                                <i class="fas fa-wrench text-warning me-2"></i>
                                <strong>Maintenance</strong>
                              </div>
                              <small class="text-muted">Calibration and maintenance reminders</small>
                            </div>
                            <div class="switch-small">
                              <input 
                                type="checkbox" 
                                v-model="notificationSettings.types.maintenance.enabled" 
                                @change="updateNotificationSettings"
                                @click="$event.stopPropagation()"
                                :disabled="isUpdatingNotifications"
                                id="maintenanceNotificationsEnabled"
                              />
                              <span class="slider-small round" @click="toggleMaintenanceNotifications()"></span>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  <!-- Spam Prevention -->
                  <div class="setting-item">
                    <h5 class="mb-3">Spam Prevention</h5>
                    <div class="row g-3">
                      <div class="col-md-6">
                        <div class="d-flex justify-content-between align-items-center">
                          <div>
                            <label class="form-label mb-1">Enable Spam Prevention</label>
                            <small class="text-muted d-block">Limit notification frequency</small>
                          </div>
                          <div class="switch-small">
                            <input 
                              type="checkbox" 
                              v-model="notificationSettings.spamPrevention.enabled" 
                              @change="updateNotificationSettings"
                              @click="$event.stopPropagation()"
                              :disabled="isUpdatingNotifications"
                              id="spamPreventionEnabled"
                            />
                            <span class="slider-small round" @click="toggleSpamPrevention()"></span>
                          </div>
                        </div>
                      </div>
                      <div class="col-md-6" v-if="notificationSettings.spamPrevention.enabled">
                        <label class="form-label">Minimum Interval (minutes)</label>
                        <select 
                          v-model.number="notificationSettings.spamPrevention.minInterval" 
                          class="form-select"
                          @change="updateNotificationSettings"
                          :disabled="isUpdatingNotifications"
                        >
                          <option :value="1">1 minute</option>
                          <option :value="2">2 minutes</option>
                          <option :value="5">5 minutes</option>
                          <option :value="10">10 minutes</option>
                          <option :value="15">15 minutes</option>
                          <option :value="30">30 minutes</option>
                        </select>
                        <small class="text-muted">Time between same type notifications</small>
                      </div>
                    </div>
                    
                    <div v-if="notificationSettings.spamPrevention.enabled" class="row g-3 mt-2">
                      <div class="col-md-6">
                        <label class="form-label">Max Notifications/Hour</label>
                        <select 
                          v-model.number="notificationSettings.spamPrevention.maxPerHour" 
                          class="form-select"
                          @change="updateNotificationSettings"
                          :disabled="isUpdatingNotifications"
                        >
                          <option :value="6">6 per hour</option>
                          <option :value="12">12 per hour</option>
                          <option :value="24">24 per hour</option>
                          <option :value="60">No limit</option>
                        </select>
                        <small class="text-muted">Maximum notifications in one hour</small>
                      </div>
                      <div class="col-md-6">
                        <div class="d-flex justify-content-between align-items-center">
                          <div>
                            <label class="form-label mb-1">Critical Override</label>
                            <small class="text-muted d-block">Allow critical alerts to bypass limits</small>
                          </div>
                          <div class="switch-small">
                            <input 
                              type="checkbox" 
                              v-model="notificationSettings.spamPrevention.criticalOverride" 
                              @change="updateNotificationSettings"
                              @click="$event.stopPropagation()"
                              :disabled="isUpdatingNotifications"
                              id="criticalOverrideEnabled"
                            />
                            <span class="slider-small round" @click="toggleCriticalOverride()"></span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  <!-- Quiet Hours -->
                  <div class="setting-item">
                    <h5 class="mb-3">Quiet Hours</h5>
                    <div class="row g-3">
                      <div class="col-md-4">
                        <div class="d-flex justify-content-between align-items-center">
                          <div>
                            <label class="form-label mb-1">Enable Quiet Hours</label>
                            <small class="text-muted d-block">Suppress non-critical notifications</small>
                          </div>
                          <div class="switch-small">
                            <input 
                              type="checkbox" 
                              v-model="notificationSettings.quietHours.enabled" 
                              @change="updateNotificationSettings"
                              @click="$event.stopPropagation()"
                              :disabled="isUpdatingNotifications"
                              id="quietHoursEnabled"
                            />
                            <span class="slider-small round" @click="toggleQuietHours()"></span>
                          </div>
                        </div>
                      </div>
                      <div class="col-md-4" v-if="notificationSettings.quietHours.enabled">
                        <label class="form-label">Start Time</label>
                        <input 
                          type="time" 
                          v-model="notificationSettings.quietHours.startTime" 
                          class="form-control"
                          @change="updateNotificationSettings"
                          :disabled="isUpdatingNotifications"
                        >
                      </div>
                      <div class="col-md-4" v-if="notificationSettings.quietHours.enabled">
                        <label class="form-label">End Time</label>
                        <input 
                          type="time" 
                          v-model="notificationSettings.quietHours.endTime" 
                          class="form-control"
                          @change="updateNotificationSettings"
                          :disabled="isUpdatingNotifications"
                        >
                      </div>
                    </div>
                  </div>

                  <!-- Actions -->
                  <div class="setting-item">
                    <h5 class="mb-3">Actions</h5>
                    <div class="row g-3">
                      <div class="col-md-3">
                        <button 
                          class="btn btn-primary w-100" 
                          @click="updateNotificationSettings"
                          :disabled="isUpdatingNotifications"
                        >
                          <i class="fas fa-save me-2"></i>
                          {{ isUpdatingNotifications ? 'Saving...' : 'Save Settings' }}
                        </button>
                      </div>
                      <div class="col-md-3">
                        <button class="btn btn-outline-info w-100" @click="exportNotificationHistory" :disabled="isUpdatingNotifications">
                          <i class="fas fa-file-pdf me-2"></i>
                          Export to PDF
                        </button>
                      </div>
                      <div class="col-md-3">
                        <button class="btn btn-outline-secondary w-100" @click="testNotification" :disabled="isUpdatingNotifications">
                          <i class="fas fa-bell me-2"></i>
                          Test Notification
                        </button>
                      </div>
                      <div class="col-md-3">
                        <button class="btn btn-outline-warning w-100" @click="resetNotificationSettings" :disabled="isUpdatingNotifications">
                          <i class="fas fa-undo me-2"></i>
                          Reset to Default
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                <!-- Notifications Disabled Message -->
                <div v-else class="alert alert-info mt-4">
                  <i class="fas fa-info-circle me-2"></i>
                  <strong>Notifications Disabled:</strong> Enable notifications to configure spam prevention and notification types.
                </div>
              </div>
            </div>

            <!-- Data Management Settings -->
            <div v-if="activeSection === 'data'" class="settings-section">
              <h4 class="section-title">Data Management Settings</h4>
              
              <div class="data-settings">
                <!-- Reading Save Interval -->
                <div class="setting-item">
                  <h5 class="mb-3">Sensor Reading Collection</h5>
                  <div class="row g-3">
                    <div class="col-md-6">
                      <label class="form-label">Save Interval (seconds)</label>
                      <select 
                        v-model.number="dataSettings.readingSaveInterval" 
                        class="form-select"
                        @change="updateDataSettings"
                        :disabled="isUpdatingData"
                      >
                        <option :value="1">1 second (High frequency)</option>
                        <option :value="2">2 seconds</option>
                        <option :value="5">5 seconds (Recommended)</option>
                        <option :value="10">10 seconds</option>
                        <option :value="30">30 seconds</option>
                        <option :value="60">1 minute</option>
                        <option :value="300">5 minutes (Low frequency)</option>
                      </select>
                      <small class="text-muted">How often sensor readings are saved to database</small>
                    </div>
                    <div class="col-md-6">
                      <label class="form-label">Estimated Records/Day</label>
                      <input 
                        type="text" 
                        :value="Math.round(86400 / dataSettings.readingSaveInterval).toLocaleString()" 
                        class="form-control"
                        disabled
                      >
                      <small class="text-muted">Approximate database records per day</small>
                    </div>
                  </div>
                </div>

                <!-- Data Retention -->
                <div class="setting-item">
                  <h5 class="mb-3">Data Retention</h5>
                  <div class="row g-3">
                    <div class="col-md-6">
                      <div class="d-flex justify-content-between align-items-center">
                        <div>
                          <label class="form-label mb-1">Auto Cleanup</label>
                          <small class="text-muted d-block">Automatically remove old sensor data</small>
                        </div>
                        <div class="switch-small">
                          <input 
                            type="checkbox" 
                            v-model="dataSettings.autoCleanupEnabled" 
                            @change="updateDataSettings"
                            @click="$event.stopPropagation()"
                            :disabled="isUpdatingData"
                            id="autoCleanupEnabled"
                          />
                          <span class="slider-small round" @click="!isUpdatingData && (dataSettings.autoCleanupEnabled = !dataSettings.autoCleanupEnabled, updateDataSettings())"></span>
                        </div>
                      </div>
                    </div>
                    <div class="col-md-6" v-if="dataSettings.autoCleanupEnabled">
                      <label class="form-label">Retention Period (days)</label>
                      <select 
                        v-model.number="dataSettings.dataRetentionDays" 
                        class="form-select"
                        @change="updateDataSettings"
                        :disabled="isUpdatingData"
                      >
                        <option :value="7">7 days</option>
                        <option :value="14">14 days</option>
                        <option :value="30">30 days (Recommended)</option>
                        <option :value="60">60 days</option>
                        <option :value="90">90 days</option>
                        <option :value="180">180 days</option>
                        <option :value="365">1 year</option>
                      </select>
                      <small class="text-muted">Data older than this will be automatically deleted</small>
                    </div>
                  </div>
                </div>

                <!-- Storage Info -->
                <div class="setting-item">
                  <h5 class="mb-3">Storage Information</h5>
                  <div class="row g-3">
                    <div class="col-md-4">
                      <div class="info-card">
                        <div class="info-label">Current Interval</div>
                        <div class="info-value">{{ dataSettings.readingSaveInterval }}s</div>
                      </div>
                    </div>
                    <div class="col-md-4">
                      <div class="info-card">
                        <div class="info-label">Records/Hour</div>
                        <div class="info-value">{{ Math.round(3600 / dataSettings.readingSaveInterval).toLocaleString() }}</div>
                      </div>
                    </div>
                    <div class="col-md-4">
                      <div class="info-card">
                        <div class="info-label">Storage Space</div>
                        <div class="info-value">{{ calculateStorageEstimate() }}</div>
                      </div>
                    </div>
                  </div>
                  <div class="alert alert-info mt-3">
                    <i class="fas fa-info-circle me-2"></i>
                    <strong>Note:</strong> Lower intervals provide more detailed data but use more storage space. Higher intervals save space but may miss rapid changes.
                  </div>
                </div>

                <!-- Data Actions -->
                <div class="setting-item">
                  <h5 class="mb-3">Data Actions</h5>
                  <div class="row g-3">
                    <div class="col-md-3">
                      <button 
                        class="btn btn-primary w-100" 
                        @click="updateDataSettings"
                        :disabled="isUpdatingData"
                      >
                        <i class="fas fa-save me-2"></i>
                        {{ isUpdatingData ? 'Saving...' : 'Save Settings' }}
                      </button>
                    </div>
                    <div class="col-md-3">
                      <button class="btn btn-outline-info w-100" @click="exportData" :disabled="isUpdatingData">
                        <i class="fas fa-download me-2"></i>
                        Export Data
                      </button>
                    </div>
                    <div class="col-md-3">
                      <button class="btn btn-outline-warning w-100" @click="cleanupOldData" :disabled="isUpdatingData">
                        <i class="fas fa-broom me-2"></i>
                        Cleanup Now
                      </button>
                    </div>
                    <div class="col-md-3">
                      <button class="btn btn-outline-danger w-100" @click="clearAllData" :disabled="isUpdatingData">
                        <i class="fas fa-trash-alt me-2"></i>
                        Clear All Data
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <!-- System Info -->
            <div v-if="activeSection === 'about'" class="settings-section">
              <h4 class="section-title">About System</h4>
              
              <div class="system-info">
                <div class="info-grid">
                  <div class="info-item">
                    <div class="info-label">Application Version</div>
                    <div class="info-value">v1.0.0</div>
                  </div>
                  <div class="info-item">
                    <div class="info-label">System Status</div>
                    <div class="info-value">
                      <span class="badge bg-success">Online</span>
                    </div>
                  </div>
                  <div class="info-item">
                    <div class="info-label">Release Date</div>
                    <div class="info-value">September 2025</div>
                  </div>
                </div>

                <!-- Project Information -->
                <div class="project-info mt-4">
                  <h5 class="mb-3">Project Information</h5>
                  <div class="info-card p-3">
                    <p class="mb-3">
                      This innovative hydroponic monitoring and automation system was developed as a capstone project by BSIT students 
                      from the Department of College of Computer Studies at Mindoro State University, Calapan Campus. 
                      The system was specifically designed and implemented for the Puerto Galera Municipal Agriculture Department 
                      in 2025 to enhance modern agricultural practices and promote sustainable farming solutions.
                    </p>
                    
                    <p class="mb-3">
                      <strong>Project Objectives:</strong> To provide real-time monitoring of hydroponic systems, automated nutrient management, 
                      and comprehensive data analytics to optimize crop production while reducing manual labor and resource waste.
                    </p>
                    
                    <p class="mb-3">
                      <em>This system is developed for educational and research purposes and is not for commercial sale.</em>
                    </p>
                    
                    <div class="development-team">
                      <h6 class="mb-2">Development Team</h6>
                      <div class="team-member mb-2">
                        <strong>Lead Developer:</strong> Ariston A. Magboo Jr.
                      </div>
                      <div class="team-member mb-2">
                        <strong>Hardware Engineer:</strong> Ariston A. Magboo Jr.
                      </div>
                      <div class="team-member mb-2">
                        <strong>Prototype/Co-developer:</strong> Cael Rav Cuasay
                      </div>
                      <div class="team-member mb-2">
                        <strong>Technical Writer:</strong> Princess Maan Arellano
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

          </div>
        </div>
      </div>
    </div>

    <!-- Toast notifications for settings actions -->
    <div v-if="showToast" class="toast-notification" :class="toastType">
      <div class="toast-content">
        <i :class="getToastIcon(toastType) + ' me-2'"></i>
        {{ toastMessage }}
      </div>
    </div>

    <!-- Test SMS Modal -->
    <div v-if="showTestSMSModal" class="modal fade show d-block" tabindex="-1">
      <div class="modal-dialog">
        <div class="modal-content">
          <div class="modal-header">
            <h5 class="modal-title">
              <i class="fas fa-paper-plane me-2"></i>
              Send Test SMS
            </h5>
            <button type="button" class="btn-close" @click="showTestSMSModal = false"></button>
          </div>
          <div class="modal-body">
            <div class="mb-3">
              <label class="form-label">Phone Number</label>
              <input 
                type="tel" 
                v-model="testSMSForm.phoneNumber" 
                class="form-control" 
                placeholder="+1234567890"
              >
              <small class="text-muted">Include country code</small>
            </div>
            <div class="mb-3">
              <label class="form-label">Test Type</label>
              <select v-model="testSMSForm.testType" class="form-select">
                <option value="basic">Basic Test Message</option>
                <option value="alert">Alert Test</option>
                <option value="menu">System Menu</option>
              </select>
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-secondary" @click="showTestSMSModal = false">
              Cancel
            </button>
            <button type="button" class="btn btn-primary" @click="executeTestSMS">
              <i class="fas fa-paper-plane me-2"></i>
              Send Test SMS
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- SMS History Modal -->
    <div v-if="showSMSHistoryModal" class="modal fade show d-block" tabindex="-1">
      <div class="modal-dialog modal-lg">
        <div class="modal-content">
          <div class="modal-header">
            <h5 class="modal-title">
              <i class="fas fa-history me-2"></i>
              SMS Message History
            </h5>
            <button type="button" class="btn-close" @click="showSMSHistoryModal = false"></button>
          </div>
          <div class="modal-body scrollable-modal-body">
            <div v-if="isLoadingSMSHistory" class="text-center py-4">
              <div class="spinner-border text-primary" role="status">
                <span class="visually-hidden">Loading...</span>
              </div>
            </div>
            <div v-else-if="smsHistory.length === 0" class="text-center py-4">
              <i class="fas fa-inbox me-2"></i>
              No SMS messages found
            </div>
            <div v-else class="sms-history-list">
              <div 
                v-for="message in smsHistory" 
                :key="message._id"
                class="sms-message-item"
                :class="message.direction"
              >
                <div class="message-header">
                  <div class="message-info">
                    <span class="phone-number">{{ message.phoneNumber }}</span>
                    <span class="message-direction" :class="message.direction">
                      <i :class="message.direction === 'incoming' ? 'fas fa-arrow-down' : 'fas fa-arrow-up'"></i>
                      {{ message.direction }}
                    </span>
                  </div>
                  <div class="message-meta">
                    <span class="message-time">{{ formatMessageTime(message.createdAt) }}</span>
                    <span class="badge" :class="getMessageStatusColor(message.status)">
                      {{ message.status }}
                    </span>
                  </div>
                </div>
                <div class="message-content">{{ message.message }}</div>
                <div v-if="message.messageType" class="message-type">
                  <small class="text-muted">Type: {{ message.messageType }}</small>
                </div>
              </div>
            </div>
          </div>
          <div class="modal-footer">
            <button 
              type="button" 
              class="btn btn-danger me-auto" 
              @click="clearAllSMSHistory"
              :disabled="smsHistory.length === 0"
            >
              <i class="fas fa-trash-alt me-2"></i>
              Clear All History
            </button>
            <button type="button" class="btn btn-secondary" @click="showSMSHistoryModal = false">
              Close
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- Authentication Modal -->
    <AuthenticationModal
      :show="showAuthModal"
      :title="authModalTitle"
      :subtitle="authModalSubtitle"
      mode="verify"
      :skip-local-validation="true"
      @success="handleAuthSuccess"
      @cancel="handleAuthCancel"
      @close="handleAuthClose"
    />
  </div>
</template>

<script setup>
import { ref, onMounted, computed } from 'vue'
import { useThemeStore } from '@/store/theme'
import AuthenticationModal from '@/components/modals/AuthenticationModal.vue'
import axios from 'axios'

const theme = useThemeStore()
const API_URL = process.env.VUE_APP_API_URL || 'http://localhost:5000/api'

// State
const activeSection = ref('sms') // Default to SMS settings
const showToast = ref(false)
const toastMessage = ref('')
const toastType = ref('success')
const isUpdatingSMS = ref(false)

// SMS modals
const showTestSMSModal = ref(false)
const showSMSHistoryModal = ref(false)
const isLoadingSMSHistory = ref(false)

// SMS data
const smsSettings = ref({
  isActive: false,
  alertsEnabled: true,
  ruleNotificationsEnabled: true,
  userRepliesEnabled: true,
  maxMessagesPerHour: 10,
  retryAttempts: 3,
  retryInterval: 300,
  simStatus: {
    signalStrength: 0,
    networkStatus: 'unknown',
    lastUpdate: null
  }
})

const smsHistory = ref([])

// Data Management Settings
const dataSettings = ref({
  readingSaveInterval: 5, // seconds
  autoCleanupEnabled: true,
  dataRetentionDays: 30,
  maxRecordsPerDay: 17280 // 24*60*60/5 = records per day at 5 second intervals
})

// Notification Settings
const notificationSettings = ref({
  enabled: true,
  types: {
    sensor: {
      enabled: true,
      priority: 'medium',
      threshold: {
        temperature: { min: 15, max: 30 },
        ph: { min: 5.5, max: 7.5 },
        ec: { min: 800, max: 1800 }
      }
    },
    system: {
      enabled: true,
      priority: 'high'
    },
    automation: {
      enabled: true,
      priority: 'medium'
    },
    maintenance: {
      enabled: true,
      priority: 'low'
    }
  },
  channels: {
    inApp: true,
    sms: false,
    email: false
  },
  spamPrevention: {
    enabled: true,
    minInterval: 5, // minutes between same type notifications
    maxPerHour: 12, // maximum notifications per hour
    criticalOverride: true // allow critical alerts to bypass spam prevention
  },
  quietHours: {
    enabled: false,
    startTime: '22:00',
    endTime: '07:00'
  }
})

const isUpdatingNotifications = ref(false)

const isUpdatingData = ref(false)

const testSMSForm = ref({
  phoneNumber: '',
  testType: 'basic'
})

// Authentication Modal State
const showAuthModal = ref(false)
const authModalTitle = ref('')
const authModalSubtitle = ref('')
const authAction = ref(null)

// Available sections - only functional ones
const availableSections = computed(() => [
  { id: 'sms', title: 'SMS Alerts', icon: 'fas fa-comment-sms' },
  { id: 'notifications', title: 'Notifications', icon: 'fas fa-bell' },
  { id: 'data', title: 'Data Management', icon: 'fas fa-database' },
  { id: 'about', title: 'About', icon: 'fas fa-info-circle' }
])

// Utility functions
const debounce = (func, wait) => {
  let timeout
  return function executedFunction(...args) {
    const later = () => {
      clearTimeout(timeout)
      func(...args)
    }
    clearTimeout(timeout)
    timeout = setTimeout(later, wait)
  }
}

const showToastMessage = (message, type = 'success') => {
  toastMessage.value = message
  toastType.value = type
  showToast.value = true
  setTimeout(() => {
    showToast.value = false
  }, 3000)
}

const getToastIcon = (type) => {
  switch (type) {
    case 'success': return 'fas fa-check-circle'
    case 'error': return 'fas fa-exclamation-circle'
    case 'warning': return 'fas fa-exclamation-triangle'
    default: return 'fas fa-info-circle'
  }
}

// SMS Methods
const loadSMSSettings = async () => {
  try {
    const token = localStorage.getItem('authToken')
    const response = await axios.get(`${API_URL}/sms/settings`, {
      headers: { Authorization: `Bearer ${token}` }
    })
    
    if (response.data.success) {
      smsSettings.value = { ...smsSettings.value, ...response.data.data }
    }
  } catch (error) {
    console.error('Error loading SMS settings:', error)
    showToastMessage('Failed to load SMS settings', 'error')
  }
}

const loadDataSettings = async () => {
  try {
    const token = localStorage.getItem('authToken')
    const response = await axios.get(`${API_URL}/settings/data`, {
      headers: { Authorization: `Bearer ${token}` }
    })
    
    if (response.data.success) {
      dataSettings.value = { ...dataSettings.value, ...response.data.data }
    }
  } catch (error) {
    console.error('Error loading data settings:', error)
    showToastMessage('Failed to load data settings', 'error')
  }
}

const updateSMSSettings = async () => {
  if (isUpdatingSMS.value) return
  
  isUpdatingSMS.value = true
  
  try {
    const token = localStorage.getItem('authToken')
    if (!token) {
      showToastMessage('Authentication required. Please log in again.', 'error')
      return
    }

    const response = await axios.put(`${API_URL}/sms/settings`, smsSettings.value, {
      headers: { 
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      timeout: 5000
    })

    if (response.data.success) {
      showToastMessage('SMS settings updated successfully', 'success')
    } else {
      throw new Error(response.data.message || 'Update failed')
    }
  } catch (error) {
    console.error('Error updating SMS settings:', error)
    
    // Don't revert the toggle state on error - let user see their change
    let errorMessage = 'Failed to update SMS settings'
    if (error.response?.status === 401) {
      errorMessage = 'Authentication failed. Please log in again.'
    } else if (error.response?.status === 403) {
      errorMessage = 'Permission denied. Admin access required.'
    } else if (error.response?.status === 404) {
      errorMessage = 'Backend endpoint not available. Settings saved locally.'
      showToastMessage(errorMessage, 'warning')
      return
    } else if (error.code === 'ECONNABORTED') {
      errorMessage = 'Request timeout. Settings saved locally.'
      showToastMessage(errorMessage, 'warning')
      return
    } else if (error.response?.data?.message) {
      errorMessage = error.response.data.message
    }
    
    showToastMessage(errorMessage, 'error')
    
    // Only reload settings on authentication/permission errors
    if (error.response?.status === 401 || error.response?.status === 403) {
      await loadSMSSettings()
    }
  } finally {
    isUpdatingSMS.value = false
  }
}

const debouncedUpdateSMSSettings = debounce(updateSMSSettings, 1000)

const updateSMSSettingsDebounced = () => {
  debouncedUpdateSMSSettings()
}

const sendTestSMS = () => {
  showTestSMSModal.value = true
}

const executeTestSMS = async () => {
  if (!testSMSForm.value.phoneNumber) {
    showToastMessage('Please enter a phone number', 'error')
    return
  }

  try {
    const token = localStorage.getItem('authToken')
    await axios.post(`${API_URL}/sms/test`, {
      phoneNumber: testSMSForm.value.phoneNumber,
      testType: testSMSForm.value.testType
    }, {
      headers: { Authorization: `Bearer ${token}` }
    })
    
    showTestSMSModal.value = false
    showToastMessage('Test SMS sent successfully', 'success')
    
    testSMSForm.value = {
      phoneNumber: '',
      testType: 'basic'
    }
  } catch (error) {
    console.error('Error sending test SMS:', error)
    showToastMessage('Failed to send test SMS', 'error')
  }
}

const viewSMSHistory = async () => {
  showSMSHistoryModal.value = true
  isLoadingSMSHistory.value = true
  
  try {
    const token = localStorage.getItem('authToken')
    const response = await axios.get(`${API_URL}/sms/history?limit=50`, {
      headers: { Authorization: `Bearer ${token}` }
    })
    
    if (response.data.success) {
      smsHistory.value = response.data.data.messages
    }
  } catch (error) {
    console.error('Error loading SMS history:', error)
    showToastMessage('Failed to load SMS history', 'error')
  } finally {
    isLoadingSMSHistory.value = false
  }
}

const refreshSMSStatus = async () => {
  await loadSMSSettings()
  showToastMessage('SMS status refreshed', 'success')
}

// Utility functions for SMS
const getSignalBars = (strength) => {
  if (strength >= -80)   return 4
  if (strength >= -90)   return 3
  if (strength >= -100)  return 2
  if (strength >= -110)  return 1
  return 0
}

const getNetworkStatusColor = (status) => {
  switch (status) {
    case 'registered_home':
    case 'registered_roaming':
      return 'bg-success'
    case 'searching':
      return 'bg-warning'
    case 'registration_denied':
    case 'not_registered':
      return 'bg-danger'
    default:
      return 'bg-secondary'
  }
}

const formatNetworkStatus = (status) => {
  switch (status) {
    case 'registered_home': return 'Registered'
    case 'registered_roaming': return 'Roaming'
    case 'searching': return 'Searching'
    case 'registration_denied': return 'Denied'
    case 'not_registered': return 'Not Registered'
    default: return 'Unknown'
  }
}

const formatMessageTime = (dateString) => {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  }).format(new Date(dateString))
}

const getMessageStatusColor = (status) => {
  switch (status) {
    case 'sent': return 'bg-success'
    case 'delivered': return 'bg-primary'
    case 'failed': return 'bg-danger'
    case 'pending': return 'bg-warning'
    case 'received': return 'bg-info'
    case 'queued': return 'bg-info'
    case 'processing': return 'bg-warning'
    default: return 'bg-secondary'
  }
}

const clearAllSMSHistory = () => {
  authModalTitle.value = 'Clear SMS History'
  authModalSubtitle.value = 'Are you sure you want to clear ALL SMS history? This cannot be undone.'
  authAction.value = performClearAllSMSHistory
  showAuthModal.value = true
}

const performClearAllSMSHistory = async () => {
  try {
    const token = localStorage.getItem('authToken')
    const response = await axios.delete(`${API_URL}/sms/history`, {
      headers: { Authorization: `Bearer ${token}` }
    })
    
    smsHistory.value = []
    showToastMessage(`${response.data.data?.deletedCount || 0} messages cleared`, 'success')
  } catch (error) {
    console.error('Error clearing SMS history:', error)
    showToastMessage('Failed to clear SMS history', 'error')
  }
}

// Data Management Methods
const updateDataSettings = async () => {
  if (isUpdatingData.value) return
  
  isUpdatingData.value = true
  
  try {
    const token = localStorage.getItem('authToken')
    const response = await axios.put(`${API_URL}/settings/data`, dataSettings.value, {
      headers: { Authorization: `Bearer ${token}` },
      timeout: 5000
    })
    
    if (response.data.success) {
      showToastMessage('Data settings updated successfully', 'success')
    }
  } catch (error) {
    console.error('Error updating data settings:', error)
    
    // Don't revert the toggle state on error - let user see their change
    let errorMessage = 'Failed to update data settings'
    if (error.response?.status === 404) {
      errorMessage = 'Backend endpoint not available. Settings saved locally.'
      // Show warning instead of error for missing endpoint
      showToastMessage(errorMessage, 'warning')
    } else if (error.code === 'ECONNABORTED') {
      errorMessage = 'Connection timeout. Settings saved locally.'
      showToastMessage(errorMessage, 'warning')
    } else {
      showToastMessage(errorMessage, 'error')
    }
  } finally {
    isUpdatingData.value = false
  }
}

const calculateStorageEstimate = () => {
  const recordsPerDay = 86400 / dataSettings.value.readingSaveInterval
  const recordSizeKB = 0.5 // Approximate size per record in KB
  const dailyStorageMB = (recordsPerDay * recordSizeKB) / 1024
  
  if (dailyStorageMB < 1) {
    return `${Math.round(dailyStorageMB * 1024)}KB/day`
  } else {
    return `${dailyStorageMB.toFixed(1)}MB/day`
  }
}

const exportData = async () => {
  try {
    const token = localStorage.getItem('authToken')
    const response = await axios.get(`${API_URL}/readings/download`, {
      headers: { Authorization: `Bearer ${token}` },
      responseType: 'blob'
    })
    
    const blob = new Blob([response.data], { type: 'text/csv' })
    const url = window.URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `sensor-data-${new Date().toISOString().split('T')[0]}.csv`
    link.click()
    window.URL.revokeObjectURL(url)
    
    showToastMessage('Data exported successfully', 'success')
  } catch (error) {
    console.error('Error exporting data:', error)
    showToastMessage('Failed to export data', 'error')
  }
}

const cleanupOldData = () => {
  authModalTitle.value = 'Confirm Data Cleanup'
  authModalSubtitle.value = `Remove sensor data older than ${dataSettings.value.dataRetentionDays} days?`
  authAction.value = performCleanupOldData
  showAuthModal.value = true
}

const performCleanupOldData = async () => {
  try {
    const token = localStorage.getItem('authToken')
    const response = await axios.delete(`${API_URL}/readings/cleanup`, {
      headers: { Authorization: `Bearer ${token}` },
      data: { retentionDays: dataSettings.value.dataRetentionDays }
    })
    
    showToastMessage(`${response.data.data?.deletedCount || 0} old records removed`, 'success')
  } catch (error) {
    console.error('Error cleaning up data:', error)
    showToastMessage('Failed to cleanup old data', 'error')
  }
}

const clearAllData = () => {
  authModalTitle.value = 'Clear All Data'
  authModalSubtitle.value = 'This will permanently delete ALL sensor data. This action cannot be undone!'
  authAction.value = performClearAllData
  showAuthModal.value = true
}

const performClearAllData = async () => {
  try {
    const token = localStorage.getItem('authToken')
    const response = await axios.delete(`${API_URL}/readings/all`, {
      headers: { Authorization: `Bearer ${token}` }
    })
    
    showToastMessage(`${response.data.data?.deletedCount || 0} records deleted`, 'success')
  } catch (error) {
    console.error('Error clearing all data:', error)
    showToastMessage('Failed to clear all data', 'error')
  }
}

// Notification Settings Methods
const loadNotificationSettings = async () => {
  try {
    const token = localStorage.getItem('authToken')
    if (!token) {
      console.log('No auth token available, using default notification settings')
      return
    }
    
    const response = await axios.get(`${API_URL}/notifications/settings`, {
      headers: { Authorization: `Bearer ${token}` }
    })
    
    if (response.data.success && response.data.notificationSettings) {
      // Safely merge the data without breaking the reactive structure
      const serverSettings = response.data.notificationSettings
      
      // Update each property individually to maintain reactivity
      if (typeof serverSettings.enabled === 'boolean') {
        notificationSettings.value.enabled = serverSettings.enabled
      }
      
      if (serverSettings.spamPrevention) {
        Object.assign(notificationSettings.value.spamPrevention, serverSettings.spamPrevention)
      }
      
      if (serverSettings.types) {
        Object.assign(notificationSettings.value.types, serverSettings.types)
      }
      
      if (serverSettings.channels) {
        Object.assign(notificationSettings.value.channels, serverSettings.channels)
      }
      
      if (serverSettings.quietHours) {
        Object.assign(notificationSettings.value.quietHours, serverSettings.quietHours)
      }
    }
  } catch (error) {
    console.error('Error loading notification settings:', error)
    if (error.response?.status !== 401) {
      showToastMessage('Failed to load notification settings, using defaults', 'warning')
    }
  }
}

const updateNotificationSettings = async () => {
  if (isUpdatingNotifications.value) return
  
  isUpdatingNotifications.value = true
  
  try {
    const token = localStorage.getItem('authToken')
    if (!token) {
      showToastMessage('Authentication required', 'error')
      return
    }
    
    // Validate the notification settings structure before sending
    const settings = notificationSettings.value
    if (!settings || typeof settings.enabled !== 'boolean') {
      showToastMessage('Invalid notification settings structure', 'error')
      return
    }
    
    // Ensure types have proper structure
    if (settings.types) {
      Object.keys(settings.types).forEach(key => {
        if (typeof settings.types[key] === 'boolean') {
          // Convert boolean back to object structure
          settings.types[key] = {
            enabled: settings.types[key],
            priority: key === 'system' ? 'high' : 'medium'
          }
          if (key === 'sensor') {
            settings.types[key].threshold = {
              temperature: { min: 15, max: 30 },
              ph: { min: 5.5, max: 7.5 },
              ec: { min: 800, max: 1800 }
            }
          }
        }
      })
    }
    
    const response = await axios.put(`${API_URL}/notifications/settings`, { 
      notificationSettings: settings
    }, {
      headers: { Authorization: `Bearer ${token}` }
    })
    
    if (response.data.success) {
      showToastMessage('Notification settings updated successfully', 'success')
    }
  } catch (error) {
    console.error('Error updating notification settings:', error)
    
    let errorMessage = 'Failed to update notification settings'
    if (error.response?.status === 401) {
      errorMessage = 'Authentication required. Please log in again.'
    } else if (error.response?.status === 400) {
      errorMessage = 'Invalid notification settings format'
    } else if (error.response?.data?.message) {
      errorMessage = error.response.data.message
    }
    
    showToastMessage(errorMessage, 'error')
  } finally {
    isUpdatingNotifications.value = false
  }
}

const exportNotificationHistory = async () => {
  try {
    const token = localStorage.getItem('authToken')
    const response = await axios.post(`${API_URL}/notifications/export`, {
      format: 'pdf',
      dateRange: {
        startDate: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString(),
        endDate: new Date().toISOString()
      }
    }, {
      headers: { Authorization: `Bearer ${token}` },
      responseType: 'blob'
    })
    
    const blob = new Blob([response.data], { type: 'application/pdf' })
    const url = window.URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `notification_history_${new Date().toISOString().split('T')[0]}.pdf`
    link.click()
    window.URL.revokeObjectURL(url)
    
    showToastMessage('Notification history exported successfully', 'success')
  } catch (error) {
    console.error('Error exporting notification history:', error)
    showToastMessage('Failed to export notification history', 'error')
  }
}

const testNotification = async () => {
  try {
    const token = localStorage.getItem('authToken')
    const response = await axios.post(`${API_URL}/notifications/test`, {
      type: 'test',
      message: 'This is a test notification from your hydroponic system settings.'
    }, {
      headers: { Authorization: `Bearer ${token}` }
    })
    
    if (response.data.success) {
      showToastMessage('Test notification sent successfully', 'success')
    }
  } catch (error) {
    console.error('Error sending test notification:', error)
    showToastMessage('Failed to send test notification', 'error')
  }
}

const resetNotificationSettings = () => {
  authModalTitle.value = 'Reset Notification Settings'
  authModalSubtitle.value = 'Are you sure you want to reset all notification settings to default?'
  authAction.value = performResetNotificationSettings
  showAuthModal.value = true
}

const performResetNotificationSettings = async () => {
  try {
    const token = localStorage.getItem('authToken')
    const response = await axios.post(`${API_URL}/notifications/settings/reset`, {}, {
      headers: { Authorization: `Bearer ${token}` }
    })
    
    if (response.data.success && response.data.notificationSettings) {
      Object.assign(notificationSettings.value, response.data.notificationSettings)
      showToastMessage('Notification settings reset to default', 'success')
    }
  } catch (error) {
    console.error('Error resetting notification settings:', error)
    showToastMessage('Failed to reset notification settings', 'error')
  }
}

// Safe toggle methods for notifications
const toggleNotifications = () => {
  if (isUpdatingNotifications.value) return
  if (typeof notificationSettings.value.enabled === 'boolean') {
    notificationSettings.value.enabled = !notificationSettings.value.enabled
    updateNotificationSettings()
  }
}

const toggleSensorNotifications = () => {
  if (isUpdatingNotifications.value) return
  if (notificationSettings.value.types?.sensor) {
    // Ensure we maintain the object structure
    if (typeof notificationSettings.value.types.sensor === 'boolean') {
      notificationSettings.value.types.sensor = {
        enabled: !notificationSettings.value.types.sensor,
        priority: 'medium',
        threshold: {
          temperature: { min: 15, max: 30 },
          ph: { min: 5.5, max: 7.5 },
          ec: { min: 800, max: 1800 }
        }
      }
    } else if (typeof notificationSettings.value.types.sensor.enabled === 'boolean') {
      notificationSettings.value.types.sensor.enabled = !notificationSettings.value.types.sensor.enabled
    }
    updateNotificationSettings()
  }
}

const toggleSystemNotifications = () => {
  if (isUpdatingNotifications.value) return
  if (notificationSettings.value.types?.system) {
    // Ensure we maintain the object structure
    if (typeof notificationSettings.value.types.system === 'boolean') {
      notificationSettings.value.types.system = {
        enabled: !notificationSettings.value.types.system,
        priority: 'high'
      }
    } else if (typeof notificationSettings.value.types.system.enabled === 'boolean') {
      notificationSettings.value.types.system.enabled = !notificationSettings.value.types.system.enabled
    }
    updateNotificationSettings()
  }
}

const toggleAutomationNotifications = () => {
  if (isUpdatingNotifications.value) return
  if (notificationSettings.value.types?.automation) {
    // Ensure we maintain the object structure
    if (typeof notificationSettings.value.types.automation === 'boolean') {
      notificationSettings.value.types.automation = {
        enabled: !notificationSettings.value.types.automation,
        priority: 'medium'
      }
    } else if (typeof notificationSettings.value.types.automation.enabled === 'boolean') {
      notificationSettings.value.types.automation.enabled = !notificationSettings.value.types.automation.enabled
    }
    updateNotificationSettings()
  }
}

const toggleMaintenanceNotifications = () => {
  if (isUpdatingNotifications.value) return
  if (notificationSettings.value.types?.maintenance) {
    // Ensure we maintain the object structure
    if (typeof notificationSettings.value.types.maintenance === 'boolean') {
      notificationSettings.value.types.maintenance = {
        enabled: !notificationSettings.value.types.maintenance,
        priority: 'low'
      }
    } else if (typeof notificationSettings.value.types.maintenance.enabled === 'boolean') {
      notificationSettings.value.types.maintenance.enabled = !notificationSettings.value.types.maintenance.enabled
    }
    updateNotificationSettings()
  }
}

const toggleSpamPrevention = () => {
  if (isUpdatingNotifications.value) return
  if (notificationSettings.value.spamPrevention && typeof notificationSettings.value.spamPrevention.enabled === 'boolean') {
    notificationSettings.value.spamPrevention.enabled = !notificationSettings.value.spamPrevention.enabled
    updateNotificationSettings()
  }
}

const toggleCriticalOverride = () => {
  if (isUpdatingNotifications.value) return
  if (notificationSettings.value.spamPrevention && typeof notificationSettings.value.spamPrevention.criticalOverride === 'boolean') {
    notificationSettings.value.spamPrevention.criticalOverride = !notificationSettings.value.spamPrevention.criticalOverride
    updateNotificationSettings()
  }
}

const toggleQuietHours = () => {
  if (isUpdatingNotifications.value) return
  if (notificationSettings.value.quietHours && typeof notificationSettings.value.quietHours.enabled === 'boolean') {
    notificationSettings.value.quietHours.enabled = !notificationSettings.value.quietHours.enabled
    updateNotificationSettings()
  }
}

// Authentication Modal Handlers
const handleAuthSuccess = (credentials) => {
  showAuthModal.value = false
  if (authAction.value) {
    authAction.value()
    authAction.value = null
  }
}

const handleAuthCancel = () => {
  showAuthModal.value = false
  authAction.value = null
}

const handleAuthClose = () => {
  showAuthModal.value = false
  authAction.value = null
}

// Lifecycle
onMounted(async () => {
  await loadSMSSettings()
  await loadDataSettings()
  await loadNotificationSettings()
})
</script>

<style scoped>
.settings-container {
  min-height: 100vh;
  background: var(--bg-color);
  padding-top: 2rem;
}

.settings-header {
  background: var(--card-bg);
  padding: 1.5rem;
  border-radius: 12px;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
}

.settings-nav {
  background: var(--card-bg);
  border-radius: 12px;
  padding: 1rem;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
  position: sticky;
  top: 2rem;
}

.settings-nav .nav-link {
  color: var(--text-color);
  border: none;
  border-radius: 8px;
  margin-bottom: 0.25rem;
  padding: 0.75rem 1rem;
  transition: all 0.3s ease;
}

.settings-nav .nav-link:hover {
  background: var(--glass-effect);
  transform: translateX(5px);
}

.settings-nav .nav-link.active {
  background: var(--accent-color);
  color: white;
}

.settings-content {
  background: var(--card-bg);
  border-radius: 12px;
  padding: 2rem;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
}

.section-title {
  color: var(--text-color);
  margin-bottom: 1.5rem;
  padding-bottom: 0.5rem;
  border-bottom: 2px solid var(--border-color);
}

.setting-item {
  margin-bottom: 1.5rem;
}

.form-label {
  color: var(--text-color);
  font-weight: 500;
  margin-bottom: 0.5rem;
}

.form-control, .form-select {
  background: var(--input-bg);
  border: 1px solid var(--border-color);
  color: var(--text-color);
  transition: border-color 0.15s ease-in-out, box-shadow 0.15s ease-in-out;
}

.form-control:focus, .form-select:focus {
  border-color: #007bff;
  box-shadow: 0 0 0 0.2rem rgba(0, 123, 255, 0.25);
  background: var(--input-bg);
  color: var(--text-color);
}

.notification-type-card {
  background: var(--card-bg);
  padding: 1rem;
  border-radius: 8px;
  border: 1px solid var(--border-color);
  transition: all 0.3s ease;
  min-height: 100px;
}

.notification-type-card .d-flex {
  align-items: flex-start !important;
  gap: 0.5rem;
}

.notification-type-card .switch-small {
  flex-shrink: 0;
  margin-top: 0.25rem;
}

.notification-type-card:hover {
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
}

.info-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(250px, 1fr));
  gap: 1rem;
  margin-bottom: 2rem;
}

.info-item {
  background: var(--card-bg);
  padding: 1rem;
  border-radius: 8px;
  border: 1px solid var(--border-color);
}

.info-card {
  background: var(--card-bg);
  padding: 1rem;
  border-radius: 8px;
  border: 1px solid var(--border-color);
  text-align: center;
}

.project-info .info-card {
  text-align: left;
}

.development-team {
  margin-top: 1rem;
  padding-top: 1rem;
  border-top: 1px solid var(--border-color);
}

.team-member {
  padding: 0.25rem 0;
  color: var(--text-color);
}

.team-member strong {
  color: var(--primary-color);
}

.info-label {
  font-size: 0.85rem;
  color: var(--text-color-secondary);
  margin-bottom: 0.25rem;
}

.info-value {
  font-weight: 600;
  color: var(--text-color);
}

/* Small Switch component */
.switch-small {
  position: relative;
  display: inline-block;
  width: 40px;
  height: 20px;
}

.switch-small input {
  opacity: 0;
  width: 0;
  height: 0;
  position: absolute;
}

.slider-small {
  position: absolute;
  cursor: pointer;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background-color: #ccc;
  transition: all 0.4s ease;
  border-radius: 20px;
}

.slider-small:before {
  position: absolute;
  content: "";
  height: 16px;
  width: 16px;
  left: 2px;
  bottom: 2px;
  background-color: white;
  transition: all 0.4s ease;
  border-radius: 50%;
  box-shadow: 0 1px 3px rgba(0,0,0,0.3);
}

.switch-small input:checked + .slider-small {
  background-color: #007bff !important;
}

.switch-small input:focus + .slider-small {
  box-shadow: 0 0 1px #007bff;
}

.switch-small input:checked + .slider-small:before {
  transform: translateX(20px) !important;
}

.switch-small input:disabled + .slider-small {
  opacity: 0.6;
  cursor: not-allowed;
}

.switch-small input:disabled + .slider-small:before {
  opacity: 0.6;
}

.slider-small.round {
  border-radius: 20px;
}

.slider-small.round:before {
  border-radius: 50%;
}

/* Dark mode small switch adjustments */
.dark-mode .slider-small {
  background-color: #4a5568;
}

.dark-mode input:checked + .slider-small {
  background-color: #007bff;
}

.dark-mode .slider-small:before {
  background-color: #e2e8f0;
}

.dark-mode input:disabled + .slider-small {
  background-color: #2d3748;
  opacity: 0.6;
}

/* SMS specific styles */
.sms-message-item {
  border: 1px solid var(--border-color);
  border-radius: 8px;
  padding: 1rem;
  margin-bottom: 0.75rem;
  background: var(--card-bg);
}

.sms-message-item.incoming {
  border-left: 4px solid #17a2b8;
}

.sms-message-item.outgoing {
  border-left: 4px solid #28a745;
}

.message-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 0.5rem;
}

.message-info {
  display: flex;
  align-items: center;
  gap: 1rem;
}

.phone-number {
  font-weight: 500;
  color: var(--text-color);
}

.message-direction {
  font-size: 0.8rem;
  text-transform: uppercase;
}

.message-direction.incoming {
  color: #17a2b8;
}

.message-direction.outgoing {
  color: #28a745;
}

.message-meta {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.message-time {
  font-size: 0.8rem;
  color: var(--text-color-secondary);
}

.message-content {
  color: var(--text-color);
  margin-bottom: 0.5rem;
}

.message-type {
  border-top: 1px solid var(--border-color);
  padding-top: 0.5rem;
}

.status-card {
  background: var(--card-bg);
  border: 1px solid var(--border-color);
  border-radius: 8px;
  padding: 1rem;
  text-align: center;
}

.status-label {
  font-size: 0.8rem;
  color: var(--text-color-secondary);
  margin-bottom: 0.5rem;
}

.status-value {
  font-weight: 500;
  color: var(--text-color);
}

.signal-strength {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
}

.signal-bars {
  display: flex;
  align-items: end;
  gap: 2px;
}

.signal-bar {
  width: 4px;
  background: #ccc;
  border-radius: 2px;
}

.signal-bar:nth-child(1) { height: 8px; }
.signal-bar:nth-child(2) { height: 12px; }
.signal-bar:nth-child(3) { height: 16px; }
.signal-bar:nth-child(4) { height: 20px; }

.signal-bar.active {
  background: #28a745;
}

.signal-text {
  font-size: 0.8rem;
  color: var(--text-color-secondary);
}

/* Toast notifications */
.toast-notification {
  position: fixed;
  top: 20px;
  right: 20px;
  z-index: 1050;
  min-width: 300px;
  padding: 1rem;
  border-radius: 8px;
  color: white;
  font-weight: 500;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
  animation: slideIn 0.3s ease-out;
}

.toast-notification.success {
  background: linear-gradient(135deg, #28a745, #20c997);
}

.toast-notification.error {
  background: linear-gradient(135deg, #dc3545, #e74c3c);
}

.toast-notification.warning {
  background: linear-gradient(135deg, #ffc107, #fd7e14);
}

.toast-notification.info {
  background: linear-gradient(135deg, #17a2b8, #20c997);
}

@keyframes slideIn {
  from {
    transform: translateX(100%);
    opacity: 0;
  }
  to {
    transform: translateX(0);
    opacity: 1;
  }
}

/* CSS Variables - Light Mode */
:root {
  --bg-color: #f8f9fa;
  --card-bg: #ffffff;
  --border-color: #dee2e6;
  --text-color: #212529;
  --text-color-secondary: #6c757d;
  --input-bg: #ffffff;
  --accent-color: #007bff;
  --success-color: #28a745;
  --danger-color: #dc3545;
  --warning-color: #ffc107;
  --info-color: #17a2b8;
  --glass-effect: rgba(255, 255, 255, 0.9);
}

/* Dark Mode Variables */
.dark-mode {
  --bg-color: #1a202c;
  --card-bg: #2d3748;
  --border-color: #4a5568;
  --text-color: #e2e8f0;
  --text-color-secondary: #a0aec0;
  --input-bg: #4a5568;
  --glass-effect: rgba(255, 255, 255, 0.05);
}

/* Dark mode form adjustments */
.dark-mode .form-control,
.dark-mode .form-select {
  background-color: #4a5568;
  border-color: #4a5568;
  color: #e2e8f0;
}

.dark-mode .form-control:focus,
.dark-mode .form-select:focus {
  background-color: #4a5568;
  border-color: #007bff;
  color: #e2e8f0;
}

.dark-mode .input-group-text {
  background-color: #4a5568;
  border-color: #4a5568;
  color: #e2e8f0;
}

/* Settings sections */
.settings-section {
  background: var(--card-bg);
  border: 1px solid var(--border-color);
  border-radius: 12px;
  padding: 2rem;
  margin-bottom: 1rem;
}

.section-title {
  color: var(--text-color);
  font-weight: 600;
  margin-bottom: 1.5rem;
  padding-bottom: 0.5rem;
  border-bottom: 2px solid var(--accent-color);
}

.setting-item {
  margin-bottom: 1.5rem;
}

.setting-item:last-child {
  margin-bottom: 0;
}

/* Responsive adjustments */
@media (max-width: 768px) {
  .settings-container {
    padding-top: 1rem;
  }
  
  .settings-nav {
    position: static;
    margin-bottom: 1rem;
  }
  
  .settings-content {
    padding: 1rem;
  }
  
  .info-grid {
    grid-template-columns: 1fr;
  }
}

.scrollable-modal-body {
  max-height: 60vh;
  overflow-y: auto;
}
</style>