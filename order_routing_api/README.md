# Order Routing API

This project is a small dispatch system for matching delivery orders with drivers and trucks. I built the API first, then added a React dashboard so a dispatcher can view the fleet, submit orders, and review assignments.

The main goal was to make each routing decision explainable. The service checks the safety and capacity rules before it ranks trucks and drivers. If it cannot find a valid pair, it says which rules got in the way instead of treating the order as a server error.

## What happens when an order is routed

1. The API validates the order and applies defaults for optional safety flags.
2. The routing service checks driver-and-truck pairs against the hard rules.
3. If any pairs pass, it scores them and picks the lowest-scoring valid pair.
4. It reserves the driver and truck in MongoDB, saves the assignment, and returns the pair with a human-readable reason.

If no pair passes, the API returns an `unroutable` result with blocking rules and does not create an assignment.

## Project structure and technology

- `src/routes/` defines the HTTP endpoints. Controllers stay small and hand work to services.
- `src/services/` contains the routing rules, scoring, CSV cleaning, and assignment lifecycle logic.
- `src/models/` defines the MongoDB documents for drivers, trucks, and assignments.
- `src/middleware/` handles request validation and consistent API errors.
- `client/` is the React and Vite dashboard. It calls the API through Vite's `/api` proxy.
- `server/scripts/` contains the CSV audit utility.
- `test/` contains API, routing, concurrency, and real-data tests.

The API is written in CommonJS JavaScript with Node.js, Express, Mongoose, and Zod. Jest, Supertest, and `mongodb-memory-server` are used for tests. The dashboard uses React and Vite.

There is no login screen or token-based authentication. That is intentional for this local assignment demo; do not expose the open API to an untrusted network.

## Run the application

### Requirements

- Node.js 20 or newer. The included `.nvmrc` selects Node `v22.24.0`.
- npm.
- Docker, to run MongoDB locally.

### 1. Start MongoDB

Run this once to create the MongoDB container:

```bash
docker run --name order-routing-mongo -p 27017:27017 -d mongo:7
```

If the container already exists but is stopped, start it with:

```bash
docker start order-routing-mongo
```

### 2. Configure and start the API

From the project root:

```bash
cp .env.example .env
```

The API reads `PORT` and `MONGO_URI` from the process environment; it does not load `.env` on its own. In a bash or zsh terminal, export the values from the file before starting the API:

```bash
set -a
source .env
set +a
npm install
npm run seed
npm start
```

The seed command inserts the CSV drivers and trucks only when the corresponding MongoDB collections are empty. The API also runs this same safe seeding check at startup, so it is fine to start the API without running `npm run seed` first.

Check that the API is connected to MongoDB:

```bash
curl http://localhost:3000/health
```

Expected response:

```json
{"status":"ok","mongo":"connected"}
```

### 3. Start the dashboard

Keep the API terminal running. Open a second terminal and run:

```bash
cd client
npm install
npm run dev
```

Open the Vite URL, normally `http://127.0.0.1:5173`. The dashboard uses the API at `http://localhost:3000` through its `/api` proxy. If the page loads but its fleet panels show errors, check that MongoDB and the API are both running.

### 4. Run tests

From the project root:

```bash
npm test
```

Tests use a small fixture fleet and an in-memory MongoDB, so they do not change the local fleet database. A separate golden-data test checks behavior against the supplied CSVs.

To audit the CSV files without changing them:

```bash
npm --prefix server run audit:data
```

## How routing works

### Order validation

An order needs a non-empty `orderId`, pickup and drop coordinates, positive weight and volume, and a priority of `express` or `standard`. Latitude must be between -90 and 90; longitude must be between -180 and 180. `customer` is optional. `temp_controlled` and `hazmat` are booleans and default to `false` when omitted.

Invalid fields receive a `422` response with field-level details. Malformed JSON receives `400`.

### Hard rules

Every proposed pair must pass all of these checks:

- The driver is on duty and not assigned to another active order.
- The truck is available and not assigned to another active order.
- The truck has enough weight and volume capacity.
- Temperature-controlled freight uses a refrigerated truck.
- Hazmat freight uses both a hazmat-approved truck and a hazmat-certified driver.
- A truck with a gross vehicle weight above 7,500 kg is driven by someone with an HMV licence.
- If a truck's gross vehicle weight is unknown, the service also requires an HMV licence; it does not assume the truck is light.
- The driver and truck are based at the same depot.
- The driver's existing hours plus the estimated trip are no more than nine hours for the day.
- The pickup is no more than 100 km from the depot.

Trip distance uses the Haversine formula with an Earth radius of 6,371 km. It adds the depot-to-pickup distance to the pickup-to-drop distance. Estimated hours are:

```text
(depot-to-pickup km + pickup-to-drop km) / 40 km/h + 0.5 hours handling
```

### Scoring valid pairs

Hard-rule failures are never rescued by a good score. Once invalid pairs are removed, the API chooses the valid pair with the **lowest** score. Ties are settled by driver ID and then truck ID.

| Score component | Calculation | Why it is included |
|---|---:|---|
| Truck capacity waste | `(1 - max(weight / capacity, volume / capacity)) × 40` | Favors the smallest truck that still fits the shipment. |
| Unneeded hazmat specialist | `+25` | Keeps certified drivers free for hazardous loads when possible. |
| Unneeded refrigeration | `+20` | Keeps refrigerated trucks available for temperature-controlled loads. |
| Unneeded HMV licence | `+15` | Avoids using a heavy-vehicle driver for a truck that does not require one. |
| Distance | `trip distance / 100 × 5` | Slightly favors shorter trips. |
| Driver rating | Express: `−rating × 4`; standard: `+rating × 2` | Favors highly rated drivers for express work and helps preserve them for express orders otherwise. |

The assignment includes a `reason` assembled from the winning pair's score details. This is meant to make the decision understandable to a dispatcher, not just expose a numeric score.

## API reference

All endpoints are open and require no username, password, or token. Use the API directly on port 3000, or use `/api` through the dashboard's Vite proxy.

```bash
export API=http://localhost:3000
```

### `GET /health`

Checks that the API is responding and reports whether MongoDB is connected.

```bash
curl -sS "$API/health"
```

```json
{"status":"ok","mongo":"connected"}
```

### `GET /drivers` and `GET /drivers?availableOnly=true`

Lists drivers. With `availableOnly=true`, only on-duty drivers who are not assigned are returned.

```bash
curl -sS "$API/drivers?availableOnly=true"
```

```json
{"drivers":[{"driverId":"D003","name":"Sunil Sharma","licenceClass":"HMV","onDuty":true,"assignedOrderId":null}]}
```

The response above is shortened; the API returns the full driver documents.

### `GET /trucks` and `GET /trucks?availableOnly=true`

Lists trucks. With `availableOnly=true`, only available, unassigned trucks are returned.

```bash
curl -sS "$API/trucks?availableOnly=true"
```

```json
{"trucks":[{"truckId":"T001","type":"mini","capacityKg":750,"capacityM3":4,"depot":"DEL","status":"available","assignedOrderId":null}]}
```

The response above is shortened; the API returns the full truck documents.

### `POST /orders/route`

Routes one order. New assignments return `201`.

```bash
curl -sS -X POST "$API/orders/route" \
  -H 'Content-Type: application/json' \
  -d '{
    "orderId":"ORDER-1",
    "pickupLat":28.6139,
    "pickupLon":77.209,
    "dropLat":28.6139,
    "dropLon":77.209,
    "weightKg":100,
    "volumeM3":1,
    "priority":"standard",
    "temp_controlled":false,
    "hazmat":false
  }'
```

Here is the shortened response shape from the deterministic test fleet. Real driver and truck IDs depend on the current fleet:

```json
{
  "assignment": {
    "orderId": "ORDER-1",
    "driver": "D001",
    "truck": "T001",
    "estimatedHours": 0.5,
    "distanceKm": 0,
    "reason": "Smallest valid truck (20% utilised), non-hazmat driver kept free, refrigerated truck kept available, HMV driver kept for heavy trucks, rating 4.5, preserving top-rated drivers for express, 0.0 km trip.",
    "status": "active"
  },
  "idempotentReplay": false
}
```

If no pair passes the rules, the API returns `200` with the reasons and does not save an assignment:

```json
{
  "status": "unroutable",
  "blockingRules": [
    {
      "rule": "capacity",
      "pairsBlocked": 1,
      "example": "capacityKg 100 kg is below weightKg 500 kg.",
      "eliminatedAll": true
    }
  ]
}
```

The `pairsBlocked` count is the number of evaluated pairs that failed that rule. `eliminatedAll` tells you whether that rule affected every evaluated pair.

If a caller retries the same active order with the same normalized payload, the API returns the existing assignment with `200`:

```json
{
  "assignment": {"orderId":"ORDER-1","driver":"D001","truck":"T001","status":"active"},
  "repeated": true,
  "idempotentReplay": true
}
```

Trying to reuse an active order ID with different details returns `409`:

```json
{"error":"Order ORDER-1 is already active with a different payload."}
```

Invalid order fields return `422`, for example:

```json
{
  "error": "Validation failed",
  "details": [
    {"field":"weightKg","message":"Too small: expected number to be >0"}
  ]
}
```

Malformed JSON returns `400`:

```json
{"error":"Malformed JSON"}
```

### `POST /orders/route-batch`

Accepts an `orders` array. The service considers express orders first, then orders with fewer valid pairs, then heavier orders, and finally sorts by order ID. It routes in that order to give priority and constrained orders first access to scarce resources, but returns results in the same order the caller sent them. The response status is `207`.

```bash
curl -sS -X POST "$API/orders/route-batch" \
  -H 'Content-Type: application/json' \
  -d '{
    "orders": [
      {
        "orderId":"ORDER-1",
        "pickupLat":28.6139,"pickupLon":77.209,
        "dropLat":28.6139,"dropLon":77.209,
        "weightKg":100,"volumeM3":1,"priority":"express"
      },
      {
        "orderId":"TOO-HEAVY",
        "pickupLat":28.6139,"pickupLon":77.209,
        "dropLat":28.6139,"dropLon":77.209,
        "weightKg":100000,"volumeM3":1,"priority":"standard"
      }
    ]
  }'
```

The response gives each order its own result plus a batch summary. This abbreviated example uses a one-driver, one-truck fixture; IDs and blocking-rule counts vary with the fleet:

```json
{
  "results": [
    {
      "orderId":"ORDER-1",
      "status":"routed",
      "assignment":{"orderId":"ORDER-1","driver":"D001","truck":"T001","status":"active"},
      "idempotentReplay":false
    },
    {
      "orderId":"TOO-HEAVY",
      "status":"unroutable",
      "blockingRules":[{"rule":"capacity","pairsBlocked":1,"example":"...","eliminatedAll":true}]
    }
  ],
  "summary":{"total":2,"routed":1,"unroutable":1}
}
```

Duplicate order IDs or an invalid order reject the whole batch with `422`; none of its orders are routed. A duplicate-ID response includes the IDs:

```json
{
  "error":"Validation failed",
  "details":[{"field":"orders","message":"Batch contains duplicate order IDs: A1."}],
  "duplicateIds":["A1"]
}
```

### `GET /assignments` and `GET /assignments?status=active`

Lists assignment history. The `status` filter can be `active`, `completed`, or `cancelled`.

```bash
curl -sS "$API/assignments?status=active"
```

```json
{"assignments":[{"orderId":"ORDER-1","driverId":"D001","truckId":"T001","status":"active"}]}
```

### `GET /assignments/:orderId`

Returns the most recent assignment record for an order.

```bash
curl -sS "$API/assignments/ORDER-1"
```

```json
{"assignment":{"orderId":"ORDER-1","driverId":"D001","truckId":"T001","status":"active"}}
```

An unknown order ID returns `404`, for example:

```json
{"error":"Assignment for order MISSING was not found."}
```

### `DELETE /assignments/:orderId`

Cancels an active assignment and frees its driver and truck. A cancelled order can be routed again.

```bash
curl -sS -X DELETE "$API/assignments/ORDER-1"
```

```json
{"assignment":{"orderId":"ORDER-1","driverId":"D001","truckId":"T001","status":"cancelled"}}
```

Cancelling a completed assignment returns `409`; an unknown order returns `404`.

### `POST /assignments/:orderId/complete`

Marks an active assignment completed, frees the truck and driver, and adds the estimated trip hours to the driver's daily total.

```bash
curl -sS -X POST "$API/assignments/ORDER-1/complete"
```

```json
{"assignment":{"orderId":"ORDER-1","driverId":"D001","truckId":"T001","estimatedHours":0.5,"status":"completed"}}
```

Completing a cancelled assignment returns `409`; an unknown order returns `404`.
A completed order cannot be routed again.

### `GET /data-quality`

Returns CSV loading and cleaning warnings recorded at API startup.

```bash
curl -sS "$API/data-quality"
```

```json
{"loadWarnings":[{"file":"orders.csv","row":31,"reason":"duplicate order_id O0001; first occurrence is row 2; conflicting content","action":"quarantined"}]}
```

## What I found in the CSV files

The audit report is saved in [`audit_output.txt`](./audit_output.txt). It found no issues in `drivers.csv` or `trucks.csv`, and five issues in `orders.csv`:

| CSV row | Finding | How the application handles it |
|---|---|---|
| 31 | `O0001` repeats an earlier ID with different content. | The conflicting row is reported and quarantined during cleaning. Batch routing rejects duplicate IDs instead of choosing one silently. |
| 21 | `O0020` needs 39.7 m³, more than the largest truck's 38 m³ capacity. | The order remains unchanged in the CSV and is unroutable on volume. |
| 27 | `O0026` weighs 9,000 kg, more than the largest truck's 7,000 kg capacity. | The order remains unchanged in the CSV and is unroutable on weight. |
| 29 | `O0028` has a weight of 0 kg and a volume of 0 m³. | The API rejects it with `422`; both values must be greater than zero. |

I did not edit the source CSVs to make these rows appear valid. The loader cleans and seeds drivers and trucks; it does not import orders into an orders collection. Orders are submitted through the API.

To see how every row behaves when submitted, run the replay script after the API is up:

```bash
node scripts/replay_orders.js
```

It sends all 30 rows in `data/orders.csv` to `/orders/route-batch`. It does not silently skip invalid rows. In the actual replay run against `http://localhost:3001`, the API rejected the batch before routing because the CSV includes duplicate IDs and invalid `O0028`. A few rows from the printed table were:

| `order_id` | `status` | `reason` |
|---|---|---|
| `O0001` | `error` | `duplicate order_id O0001; also on CSV row(s) 31` |
| `O0002` | `not processed` | `Batch rejected: Validation failed` |
| `O0028` | `error` | `weightKg: Too small: expected number to be >0; volumeM3: Too small: expected number to be >0` |
| `O0001` | `error` | `duplicate order_id O0001; also on CSV row(s) 2` |

The script prints all 30 rows; the other rows were marked `not processed`. That replay created no assignments. Set `API_BASE_URL` if the API is running somewhere other than the default `http://localhost:3000`.

## Decisions for real-world behavior

### Retries

Before saving an assignment, the service normalizes the order and hashes its payload with SHA-256. An identical retry for an active order returns the existing assignment instead of reserving another pair. A changed payload for that active order ID returns `409`. Unroutable orders are not saved.

### Concurrent requests

A promise-queue mutex prevents two routing calls in the same Node process from evaluating and reserving the same fleet resources at once. The service also uses conditional MongoDB updates to claim only unassigned drivers and trucks. If it claims a driver but loses the truck to another request, it releases the driver and tries the next pair. A partial unique index prevents two active assignments for the same order ID.

This protects a single API process, but it is not a full distributed lock. The mutex is local to one process, and the driver update, truck update, and assignment insert are not one MongoDB transaction. Running multiple API instances would need stronger coordination, such as transactions on a replica set.

### Batch priority

The batch service checks how many valid pairs each order has before it starts routing. It processes express orders first, then the orders with the fewest options, then heavier orders, and uses order ID as a stable tie-breaker. This gives scarce vehicles to priority and constrained orders before flexible orders consume them. It is a practical greedy choice, not a guarantee of the mathematically optimal batch.

The golden-data test includes `O0016` and `O0023`: they compete for `T022`, so only one can be routed in the same batch.

### Bad input and untrusted data

Zod validates order fields before the routing service runs. Callers get `422` with field-level details for invalid values and `400` for malformed JSON. A batch with invalid rows is rejected as a whole; it is not partially routed.

CSV driver and truck values are trimmed and normalized before seeding. Depot codes are uppercased and checked against the supported depots. Invalid or missing safety flags default conservatively to `false`; an unknown truck status defaults to `maintenance`. Invalid capacities are excluded, and drivers with invalid ratings or daily hours are quarantined. The audit and `/data-quality` endpoint make these decisions visible.

### Restarts

MongoDB stores assignments and resource reservations, so they survive an API restart. The CSV files are used to seed drivers and trucks only when those collections are empty; starting the API does not overwrite fleet state already in MongoDB.

## Tests

The test suite uses a deterministic fixture fleet for normal routing tests, plus an in-memory MongoDB so it does not modify the local database. It covers:

- Each hard routing rule, scoring preferences, successful and unroutable responses.
- Idempotent retries, changed-payload conflicts, cancellation, re-routing, and completion hours.
- Batch priority, duplicate IDs, validation errors, missing assignments, and concurrent requests.
- A 20-request concurrency test to check that no driver or truck is reserved twice.
- A golden test against the supplied CSV data, including the duplicate `O0001`, unroutable `O0020`, `O0026`, `O0027`, and `O0029`, invalid `O0028`, and the `O0016`/`O0023` batch conflict.

At the last run, `npm test` passed all 101 tests across 11 suites. The dashboard production build also passed with `npm --prefix client run build`.

## What I left out

- **Road directions:** The assignment provides locations, not a road-routing service. I use straight-line Haversine distance, so travel estimates are approximate.
- **MongoDB transactions:** The local Docker setup is a standalone MongoDB instance. Transactions would require a replica set, so the code uses conditional updates and compensating releases instead.
- **Authentication and roles:** The app has no login or token flow, as requested. It is suitable for a trusted local demo, not an internet-facing deployment.
- **Automatic reassignment:** Cancelling frees the resources but does not automatically search for another driver and truck.
- **Production dashboard hosting:** React is a separate Vite app; Express does not build or serve it.

## What I would improve next

With more time, I would add road-distance estimates, run MongoDB as a replica set and use transactions, add rate limiting and dispatcher roles, support reassignment after cancellation, and improve logging and operational monitoring. I would also add accessibility and browser end-to-end checks before deploying the dashboard beyond a local demo.
