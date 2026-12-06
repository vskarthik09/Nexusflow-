import { Subject, filter, map, bufferCount } from 'rxjs';
import { Alert, Rule } from './models.js';

export const telemetryBus = new Subject();

function sourceValue(node, telemetry) {
  if (node.type === 'sensor') return telemetry.value;
  if (node.type === 'average') return telemetry.value; // rolling average can be added per device/metric
  return undefined;
}

/** Compiles the saved visual graph into a safe, data-driven evaluator (no eval/Function). */
export function compileGraph(graph = {}) {
  const nodes = graph.nodes || [];
  const edges = graph.edges || [];
  const byId = new Map(nodes.map(n => [n.id, n]));
  const incoming = id => edges.filter(e => (e.target || e.targetHandle) === id).map(e => byId.get(e.source)).filter(Boolean);
  const sensors = nodes.filter(n => n.type === 'sensor' || n.data?.kind === 'sensor');
  const thresholds = nodes.filter(n => n.type === 'threshold' || n.data?.kind === 'threshold');
  const actions = nodes.filter(n => ['webhook', 'sms', 'alert'].includes(n.type) || ['webhook', 'sms', 'alert'].includes(n.data?.kind));
  return telemetry => {
    const sensorMatches = sensors.length === 0 || sensors.some(n => {
      const label = n.data?.label || n.data?.deviceId || '';
      return !label || label.toLowerCase().includes(telemetry.deviceId.toLowerCase());
    });
    if (!sensorMatches) return [];
    const triggered = [];
    for (const threshold of thresholds) {
      const limit = Number(threshold.data?.limit ?? threshold.data?.threshold ?? 80);
      const operator = threshold.data?.operator || '>';
      const ok = operator === '>=' ? telemetry.value >= limit : operator === '<' ? telemetry.value < limit :
        operator === '<=' ? telemetry.value <= limit : operator === '==' ? telemetry.value === limit : telemetry.value > limit;
      if (ok) {
        const connected = incoming(threshold.id);
        const reachable = actions.filter(a => edges.some(e => e.source === threshold.id && e.target === a.id));
        triggered.push({ threshold, actions: reachable.length ? reachable : actions, limit });
      }
    }
    return triggered;
  };
}

export async function deployRule(userId, rule) {
  const saved = await Rule.findOneAndUpdate(
    { owner: userId, ruleId: rule.ruleId },
    { $set: { name: rule.name, graph: rule.graph, enabled: true, updatedAt: new Date() } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
  return saved;
}

const sampleWindows = new Map();
function applyMovingAverage(rule, telemetry) {
  const avgNode = (rule.graph?.nodes || []).find(n => n.type === 'average' || n.data?.kind === 'average');
  if (!avgNode) return telemetry;
  const size = Math.max(1, Math.min(1000, Number(avgNode.data?.window) || 5));
  const key = `${rule.id}:${telemetry.deviceId}:${telemetry.metric}`;
  const values = sampleWindows.get(key) || [];
  values.push(telemetry.value);
  if (values.length > size) values.shift();
  sampleWindows.set(key, values);
  return { ...telemetry, value: values.reduce((sum, v) => sum + v, 0) / values.length };
}

export async function evaluateTelemetry(userId, telemetry, io) {
  const rules = await Rule.find({ owner: userId, enabled: true });
  for (const rule of rules) {
    const evaluated = applyMovingAverage(rule, telemetry);
    const evaluator = compileGraph(rule.graph);
    for (const match of evaluator(evaluated)) {
      const actions = match.actions.length ? match.actions : [null];
      for (const action of actions) {
        const message = action?.data?.message || `${telemetry.deviceId} ${telemetry.metric} exceeded ${match.limit}`;
        const alert = await Alert.create({ owner: userId, ruleId: rule.ruleId, ...evaluated, message });
        io.to(String(userId)).emit('alert', alert);
        if (action?.data?.webhookUrl) {
          try {
            const url = new URL(action.data.webhookUrl);
            if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Unsupported webhook protocol');
            const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ event: 'nexusflow.alert', alert, telemetry: evaluated }) });
            if (!response.ok) throw new Error(`Webhook returned HTTP ${response.status}`);
            alert.status = 'webhook-sent';
            await alert.save();
          } catch (err) { console.error('Webhook delivery failed:', err.message); }
        }
      }
    }
  }
}
