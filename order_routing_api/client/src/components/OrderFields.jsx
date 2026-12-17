let orderSequence = 0;

export function createEmptyOrder(prefix = 'ORD') {
  orderSequence += 1;
  return {
    rowId: `${Date.now()}-${orderSequence}`,
    orderId: `${prefix}-${Date.now().toString(36).toUpperCase()}-${orderSequence}`,
    customer: '',
    pickupLat: '',
    pickupLon: '',
    dropLat: '',
    dropLon: '',
    weightKg: '',
    volumeM3: '',
    temp_controlled: false,
    hazmat: false,
    priority: 'standard',
  };
}

export function toOrderPayload(order) {
  return {
    orderId: order.orderId.trim(),
    ...(order.customer.trim() ? { customer: order.customer.trim() } : {}),
    pickupLat: Number(order.pickupLat),
    pickupLon: Number(order.pickupLon),
    dropLat: Number(order.dropLat),
    dropLon: Number(order.dropLon),
    weightKg: Number(order.weightKg),
    volumeM3: Number(order.volumeM3),
    temp_controlled: order.temp_controlled,
    hazmat: order.hazmat,
    priority: order.priority,
  };
}

const numericFields = [
  { name: 'pickupLat', label: 'Pickup latitude', placeholder: '28.6139', min: -90, max: 90, step: 'any' },
  { name: 'pickupLon', label: 'Pickup longitude', placeholder: '77.2090', min: -180, max: 180, step: 'any' },
  { name: 'dropLat', label: 'Drop latitude', placeholder: '19.0760', min: -90, max: 90, step: 'any' },
  { name: 'dropLon', label: 'Drop longitude', placeholder: '72.8777', min: -180, max: 180, step: 'any' },
  { name: 'weightKg', label: 'Weight', unit: 'kg', placeholder: '500', min: 0.01, step: 'any' },
  { name: 'volumeM3', label: 'Volume', unit: 'm³', placeholder: '2.5', min: 0.01, step: 'any' },
];

export default function OrderFields({ order, onChange, compact = false }) {
  return (
    <div className={compact ? 'order-fields compact-fields' : 'order-fields'}>
      <label className="field">
        <span>Order ID</span>
        <input
          required
          name="orderId"
          value={order.orderId}
          onChange={onChange}
          placeholder="ORD-1042"
        />
      </label>
      <label className="field">
        <span>Customer <em>optional</em></span>
        <input
          name="customer"
          value={order.customer}
          onChange={onChange}
          placeholder="Customer name"
        />
      </label>

      <div className="field-section-title">Route coordinates</div>
      {numericFields.slice(0, 4).map((field) => (
        <label className="field" key={field.name}>
          <span>{field.label}</span>
          <input
            required
            type="number"
            name={field.name}
            value={order[field.name]}
            onChange={onChange}
            placeholder={field.placeholder}
            min={field.min}
            max={field.max}
            step={field.step}
          />
        </label>
      ))}

      <div className="field-section-title">Cargo details</div>
      {numericFields.slice(4).map((field) => (
        <label className="field" key={field.name}>
          <span>{field.label} <em>{field.unit}</em></span>
          <input
            required
            type="number"
            name={field.name}
            value={order[field.name]}
            onChange={onChange}
            placeholder={field.placeholder}
            min={field.min}
            step={field.step}
          />
        </label>
      ))}
      <label className="field">
        <span>Priority</span>
        <select name="priority" value={order.priority} onChange={onChange}>
          <option value="standard">Standard</option>
          <option value="express">Express</option>
        </select>
      </label>

      <div className="check-options">
        <label className="check-option">
          <input
            type="checkbox"
            name="temp_controlled"
            checked={order.temp_controlled}
            onChange={onChange}
          />
          <span>Temperature controlled</span>
        </label>
        <label className="check-option">
          <input
            type="checkbox"
            name="hazmat"
            checked={order.hazmat}
            onChange={onChange}
          />
          <span>Hazmat cargo</span>
        </label>
      </div>
    </div>
  );
}
