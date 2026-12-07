import mongoose from 'mongoose';

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true }
}, { timestamps: true });

const ruleSchema = new mongoose.Schema({
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  ruleId: { type: String, required: true },
  name: { type: String, default: 'Untitled rule' },
  graph: { nodes: { type: Array, default: [] }, edges: { type: Array, default: [] } },
  enabled: { type: Boolean, default: true },
  updatedAt: { type: Date, default: Date.now }
}, { timestamps: true });
ruleSchema.index({ owner: 1, ruleId: 1 }, { unique: true });

const alertSchema = new mongoose.Schema({
  owner: { type: mongoose.Schema.Types.ObjectId, index: true },
  ruleId: String, deviceId: String, metric: String, value: Number,
  message: String, status: { type: String, default: 'triggered' },
  createdAt: { type: Date, default: Date.now }
});

export const User = mongoose.model('User', userSchema);
export const Rule = mongoose.model('Rule', ruleSchema);
export const Alert = mongoose.model('Alert', alertSchema);
export const Telemetry = mongoose.model('Telemetry', new mongoose.Schema({
  deviceId: { type: String, required: true },
  metric: { type: String, required: true },
  value: { type: Number, required: true },
  ts: { type: Date, default: Date.now }
}, { versionKey: false }));
