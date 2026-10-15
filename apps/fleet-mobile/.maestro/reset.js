var healthResponse = http.get('http://127.0.0.1:4011/__mock/health');
var health = json(healthResponse.body);
if (!healthResponse.ok || health.mode !== 'shared_mock' || !health.ok) {
  throw new Error('The isolated shared_mock server is required');
}
var response = http.post('http://127.0.0.1:4011/__mock/rpc', {
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ service: 'system', method: 'reset', args: [] })
});
if (!response.ok || json(response.body).error) throw new Error(response.body);
