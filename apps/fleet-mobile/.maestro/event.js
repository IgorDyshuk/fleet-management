// Maestro JS runs on the host. This intentionally cannot target an HTTP backend.
var healthResponse = http.get('http://127.0.0.1:4011/__mock/health');
var health = json(healthResponse.body);
if (!healthResponse.ok || health.mode !== 'shared_mock' || !health.ok) {
  throw new Error('The isolated shared_mock server is required');
}
function rpc(service, method, args) {
  var response = http.post('http://127.0.0.1:4011/__mock/rpc', {
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ service: service, method: method, args: args || [] })
  });
  var body = json(response.body);
  if (!response.ok || body.error) throw new Error(JSON.stringify(body));
  return body.result;
}
var order = rpc('orders', 'getOrder', [EVENT === 'urgent' ? 'mock-order-1240' : 'mock-order-1239']);
if (EVENT === 'assign' || EVENT === 'urgent') {
  rpc('orders', 'assignVehicle', [order.id, {
    expectedVersion: order.version,
    idempotencyKey: 'native-event-' + Date.now(),
    assignedVehicle: { id: 'admin-vehicle-01', boardNumber: 'Борт 01',
      model: 'Mercedes-Benz Sprinter', plateNumber: 'AA 1020 ВК' },
    activeVehicleShift: { id: 'shift-driver-42', startedAt: new Date().toISOString(),
      driver: { id: 'user-driver-1', name: 'Олег Петренко' } },
    estimatedEndAt: new Date(Date.now() + 90 * 60000).toISOString()
  }]);
} else if (EVENT === 'cancel') {
  rpc('orders', 'cancelOrder', [order.id, {
    expectedVersion: order.version, idempotencyKey: 'native-event-cancel-' + Date.now()
  }]);
} else throw new Error('Unknown test event');
