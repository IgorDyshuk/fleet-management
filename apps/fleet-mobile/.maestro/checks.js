var id = CHECK === 'urgent' ? 'mock-order-1240' : 'mock-order-1243';
var response = http.post('http://127.0.0.1:4011/__mock/rpc', {
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ service: 'orders', method: 'getOrder', args: [id] })
});
var body = json(response.body);
if (!response.ok || body.error) throw new Error(response.body);
if (CHECK === 'urgent') {
  if (body.result.assignment.status !== 'confirmed') throw new Error('Urgent acceptance was not committed');
} else if (CHECK === 'cancellation') {
  if (body.result.status !== 'cancelled') throw new Error('Cancellation was not committed');
} else throw new Error('Unknown check');
