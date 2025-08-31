const mongoose = require('mongoose');


const smsMessageSchema = new mongoose.Schema({
  messageId: {
    type: String,
    required: true,
    unique: true
  },
  phoneNumber: {
    type: String,
    required: true
  },
  message: {
    type: String,
    required: true
  },
  direction: {
    type: String,
    enum: ['incoming', 'outgoing'],
    required: true
  },
  messageType: {
    type: String,
    enum: ['manual', 'alert', 'rule_notification', 'system_response', 'user_query', 'debug_test'],
    default: 'manual'
  },
  status: {
    type: String,
    enum: ['queued', 'processing', 'sent', 'failed', 'received', 'permanently_failed'],
    default: 'queued'
  },
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  relatedData: {
    type: mongoose.Schema.Types.Mixed
  },
  // NEW: Retry logic fields
  attempts: {
    type: Number,
    default: 0
  },
  maxAttempts: {
    type: Number,
    default: 3
  },
  nextRetry: {
    type: Date
  },
  lastAttempt: {
    type: Date
  },
  deviceId: String,
  errorMessage: String,
  deliveredAt: Date
}, {
  timestamps: true
});

// Index for efficient queries
smsMessageSchema.index({ phoneNumber: 1, createdAt: -1 });
smsMessageSchema.index({ status: 1, messageType: 1 });
smsMessageSchema.index({ direction: 1, createdAt: -1 });

// Static method to generate message ID
smsMessageSchema.statics.generateMessageId = function() {
  return `SMS_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
};

module.exports = mongoose.model('SmsMessage', smsMessageSchema);
