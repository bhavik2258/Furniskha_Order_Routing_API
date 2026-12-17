# Order Routing API

## 1. Overview and stack

An API and dispatcher dashboard that assign eligible drivers and trucks to delivery orders. Hard routing rules determine eligibility; a weighted score ranks valid pairs.

The API uses Node.js (CommonJS), Express 4, MongoDB/Mongoose, Zod, and Jest/Supertest with `mongodb-memory-server`. The separate `client/` dashboard uses React and Vite.

## 2. Setup

Requirements: Node.js 20 or newer, npm, and Docker. The checked-in `.nvmrc` selects Node `v22.24.0`.

Start MongoDB:

```bash
docker run --name order-routing-mongo -p 27017:27017 -d mongo:7
```

In the project root, copy the environment example. No account or credential setup is needed:

```bash
cp .env.example .env
# Edit MONGO_URI or PORT if needed, then export the values:
set -a
source .env
set +a
npm install
npm run seed
npm start
```

The application does not load `.env` automatically; exporting its values is required. `npm run seed` inserts drivers and trucks only into empty collections. Run tests with `npm test`; the test database is in memory. All API endpoints are open and require no username, password, or access token.

The dashboard runs separately. With the API running, use another terminal:

```bash
cd client
npm install
npm run dev
```

Open the Vite URL (normally `http://127.0.0.1:5173`); the dashboard opens directly without a sign-in screen.

## 3. Endpoint reference

All endpoints are accessible without credentials. `/auth/login` is not registered. Response examples abbreviate fields; IDs and routing results depend on current database state.

```bash
export API=http://localhost:3000
```

### `GET /health` — public

```bash
curl -sS "$API/health"
```

```json
{"status":"ok","mongo":"connected"}
```

### `GET /drivers` and `GET /drivers?availableOnly=true`

```bash
curl -sS "$API/drivers?availableOnly=true"
```

```json
{"drivers":[{"driverId":"D003","name":"Sunil Sharma","licenceClass":"HMV","onDuty":true,"assignedOrderId":null}]}
```

### `GET /trucks` and `GET /trucks?availableOnly=true`

```bash
curl -sS "$API/trucks?availableOnly=true"
```

```json
{"trucks":[{"truckId":"T001","type":"mini","capacityKg":750,"capacityM3":4,"depot":"DEL","status":"available","assignedOrderId":null}]}
```

### `POST /orders/route`

```bash
curl -sS -X POST "$API/orders/route" \
  -H 'Content-Type: application/json' \
  -d '{"orderId":"DEMO1","pickupLat":19.076,"pickupLon":72.8777,"dropLat":19.2,"dropLon":72.9,"weightKg":500,"volumeM3":2,"temp_controlled":false,"hazmat":false,"priority":"express"}'
```

A new assignment returns `201`:

```json
{"assignment":{"orderId":"DEMO1","driver":"D-01","truck":"T-01","estimatedHours":0.8496439557,"distanceKm":13.9857582281,"status":"active","reason":"Smallest valid truck (50% utilised), non-hazmat driver kept free, refrigerated truck kept available, rating 4.6 for express order, 14.0 km trip."},"idempotentReplay":false}
```

This abbreviated example assumes an eligible 1,000 kg / 4 m³ truck with 8,000 kg GVW and an on-duty HMV driver rated 4.6; the real assignment is fleet-dependent.

Repeating the exact active order returns the same assignment with `200`:

```json
{"assignment":{"orderId":"DEMO1","driver":"D-01","truck":"T-01","status":"active"},"repeated":true,"idempotentReplay":true}
```

If no pair passes all hard rules, the API returns `200` and does not create an assignment:

```json
{"status":"unroutable","blockingRules":[{"rule":"capacity","pairsBlocked":1,"example":"capacityKg 100 kg is below weightKg 500 kg.","eliminatedAll":true}]}
```

A changed payload for an active `orderId` returns `409`:

```json
{"error":"Order DEMO1 is already active with a different payload."}
```

Invalid order fields return `422`, for example:

```json
{"error":"Validation failed","details":[{"field":"weightKg","message":"Too small: expected number to be >0"}]}
```

Malformed JSON returns `400 {"error":"Malformed JSON"}`.

### `POST /orders/route-batch`

```bash
curl -sS -X POST "$API/orders/route-batch" \
  -H 'Content-Type: application/json' \
  -d '{"orders":[{"orderId":"B1","pickupLat":28.6139,"pickupLon":77.209,"dropLat":28.7,"dropLon":77.1,"weightKg":300,"volumeM3":1.5,"priority":"express"},{"orderId":"B2","pickupLat":19.076,"pickupLon":72.8777,"dropLat":19.2,"dropLon":72.9,"weightKg":500,"volumeM3":2,"priority":"standard"}]}'
```

Returns `207`; results are in request order, with a summary:

```json
{"results":[{"orderId":"B1","status":"routed","assignment":{"driver":"D-01","truck":"T-01","status":"active"},"idempotentReplay":false},{"orderId":"B2","status":"unroutable","blockingRules":[{"rule":"capacity","pairsBlocked":1,"example":"...","eliminatedAll":true}]}],"summary":{"total":2,"routed":1,"unroutable":1}}
```

Duplicate order IDs or any invalid order reject the batch with `422`; no rows in that request are routed. A duplicate-ID response includes `duplicateIds`.

### `GET /assignments`

```bash
curl -sS "$API/assignments"
```

```json
{"assignments":[{"orderId":"DEMO1","driverId":"D-01","truckId":"T-01","status":"active"}]}
```

An optional `?status=active`, `?status=completed`, or `?status=cancelled` filters the list.

### `GET /assignments/:orderId`

```bash
curl -sS "$API/assignments/DEMO1"
```

```json
{"assignment":{"orderId":"DEMO1","driverId":"D-01","truckId":"T-01","status":"active"}}
```

Unknown IDs return `404 {"error":"Assignment for order MISSING was not found."}`.

### `DELETE /assignments/:orderId`

```bash
curl -sS -X DELETE "$API/assignments/DEMO1"
```

```json
{"assignment":{"orderId":"DEMO1","driverId":"D-01","truckId":"T-01","status":"cancelled"}}
```

Cancelling a completed assignment returns `409`; an unknown ID returns `404`.

### `POST /assignments/:orderId/complete`

```bash
curl -sS -X POST "$API/assignments/DEMO1/complete"
```

```json
{"assignment":{"orderId":"DEMO1","driverId":"D-01","truckId":"T-01","estimatedHours":0.8496439557,"status":"completed"}}
```

Completing a cancelled assignment returns `409`; an unknown ID returns `404`.

### `GET /data-quality`

```bash
curl -sS "$API/data-quality"
```

```json
{"loadWarnings":[{"file":"orders.csv","row":31,"reason":"duplicate order_id O0001; first occurrence is row 2; conflicting content","action":"quarantined"}]}
```

## 4. Data-quality findings and policy

The current CSV audit is recorded in [`audit_output.txt`](./audit_output.txt). It found no issues in `drivers.csv` or `trucks.csv`, and five issues in `orders.csv`:

| CSV row | Finding | Policy |
|---|---|---|
| 31 | Conflicting duplicate `O0001` (first seen on row 2) | Do not edit the source CSV. The later conflicting duplicate is quarantined during cleaning; batch routing rejects duplicate IDs instead of silently selecting one. |
| 21 | `O0020` volume is 39.7 m³; the largest truck is 38 m³ | Keep the row unchanged; it cannot pass the volume-capacity rule and is unroutable. |
| 27 | `O0026` weighs 9,000 kg; the largest truck is 7,000 kg | Keep the row unchanged; it cannot pass the weight-capacity rule and is unroutable. |
| 29 | `O0028` has weight 0 kg | Preserve it in replay; the API rejects it with `422` because weight must be positive. |
| 29 | `O0028` has volume 0 m³ | Preserve it in replay; the API rejects it with `422` because volume must be positive. |

Re-run the CSV audit with `npm --prefix server run audit:data`.

Run `node scripts/replay_orders.js` after starting the API; set `API_BASE_URL` to override the default API URL. No credentials are required. The script sends every row in `data/orders.csv` to `/orders/route-batch`; it does not skip invalid rows. A real run against `http://localhost:3001` reported:

```text
Submitted 30 CSV rows to http://localhost:3001/orders/route-batch.
order_id  status         driver  truck  hours  reason
O0001     error                                duplicate order_id O0001; also on CSV row(s) 31
O0002     not processed                        Batch rejected: Validation failed
O0028     error                                weightKg: Too small: expected number to be >0; volumeM3: Too small: expected number to be >0
O0001     error                                duplicate order_id O0001; also on CSV row(s) 2
```

The omitted 26 rows were also `not processed`. The API rejected the entire batch because of `O0028`; no assignments were created. The replay script additionally marks both duplicate `O0001` rows in its report.

## 5. Assumptions

- Depots are fixed to DEL, BOM, BLR, and HYD. Driver and truck depots must match.
- Distances are Haversine distances using Earth radius 6,371 km. Estimated driving time is `(depot-to-pickup + pickup-to-drop) / 40 + 0.5` hours.
- Pickup must be within 100 km of the depot; total daily driving must not exceed 9 hours.
- Trucks with GVW above 7,500 kg require an HMV driver. Unknown GVW is treated as requiring HMV.
- Temperature-controlled loads need a refrigerated truck. Hazmat loads need both an approved truck and a certified driver.
- A cancelled assignment frees its driver and truck; completion frees both and adds estimated hours to the driver. A cancelled order may be routed again.
- Completed orders cannot be routed again.
- MongoDB stores reservations and assignments. CSV files seed drivers and trucks only when those collections are empty; orders are submitted to the API, not imported into an orders collection.

## 6. Scoring rule

Hard-rule failures are excluded first. The lowest score wins among valid pairs; ties break by driver ID, then truck ID. Wasteful pairs remain valid but rank lower.

| Component | Score | Why |
|---|---:|---|
| Truck capacity waste | `(1 - max(weightKg/capacityKg, volumeM3/capacityM3)) × 40` | Prefer the smallest truck that still fits the shipment. |
| Hazmat specialist waste | `+25` for a certified driver on a non-hazmat order | Keep specialist drivers free for hazardous loads. |
| Refrigeration waste | `+20` for a refrigerated truck on a non-temperature-controlled order | Preserve reefer capacity for loads that need it. |
| HMV specialist waste | `+15` for an HMV driver on a truck with GVW ≤7,500 kg | Preserve heavy-vehicle drivers for heavier trucks. |
| Distance | `tripDistanceKm / 100 × 5` | Prefer shorter estimated trips. |
| Driver rating | Express: `−rating × 4`; standard: `+rating × 2` | Favor top ratings for express orders and reserve them for express work otherwise. |

## 7. Part C answers

- **Retries:** The normalized order payload is SHA-256 hashed. Retrying an identical active order returns its existing assignment; a changed payload for that active ID returns `409`. Unroutable results are not stored.
- **Concurrency:** A promise-queue mutex serializes routing within one Node process. Conditional MongoDB updates claim each unassigned driver and truck; if the second claim fails, the first is released and the next pair is tried. A partial unique index prevents two active assignments for one order. The mutex is process-local, and the two reservations plus assignment insert are not one transaction, so this is not full multi-instance/ACID coordination.
- **Batch order:** Express first, then fewest valid pairs, heavier weight, and order ID. This greedy order gives priority and constrained orders first access to scarce resources; it is not a global optimizer. Results return in input order. In the supplied data, batching `O0016` and `O0023` yields only one routed order because they contend for `T022`.
- **Bad input:** Zod validates request fields and reports field-level `422` details; malformed JSON gets `400`. Batch validation is all-or-nothing. The replay command submits all CSV rows so bad data is visible rather than silently skipped.
- **Untrusted data:** CSV values are parsed and normalized before seeding. Depots are trimmed and uppercased; safety booleans accept only `true`/`false`; unknown truck status defaults to maintenance, unknown safety approvals default to false, and invalid capacities are excluded. Driver rows with invalid ratings/hours and later conflicting duplicate IDs are quarantined. API orders are validated before routing.
- **Restart:** MongoDB is the source of truth for assignments and resource reservations, so state survives an API restart. CSVs seed drivers and trucks only when those collections are empty; they do not overwrite existing fleet state.

## 8. What I did not do and why

- Road-network directions are not integrated; the assignment data supports straight-line Haversine estimates, not reliable road routing.
- Mongo transactions are not enabled because they require a replica set, while the simple Docker setup uses a standalone MongoDB server.
- No authentication or user roles are implemented; the API is intended for a trusted local/demo environment. Rate limiting is also not implemented.
- Cancelling frees resources but does not automatically search for a replacement assignment.
- The React dashboard is a separate Vite development app; it is not built or served by Express for production.

## 9. What I would do next

Add road-distance routing; use Mongo transactions on a replica set; add rate limiting and dispatcher roles; support reassignment after cancellation; add structured observability and an audit trail; and productionize the existing React dashboard with deployment, accessibility checks, and end-to-end tests.
