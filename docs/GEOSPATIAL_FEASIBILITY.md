# GeoRoute AI geospatial feasibility

Research checked on 11 December 2026. The Phase 1 choice is a local Ankara OpenStreetMap (OSM) extract served by OSRM with Multi-Level Dijkstra (MLD) and a single passenger-car profile. PostgreSQL 17 and PostGIS 3.7 provide spatial persistence and queries. The planned VRP solver consumes a directed road matrix, chooses stop order, and requests road geometry for that order. A local vector basemap has separate provenance and deployment. The application shell starts with an explicitly unconfigured basemap.

## Input data and graph extent

- **Primary source.** Geofabrik lists a public Türkiye PBF and dated snapshots with checksums. The country directory inspected for this study contains no Ankara subregion. It lists the country snapshot `turkey-261201.osm.pbf` at approximately 625 MB. Download a dated snapshot once, verify upstream MD5, then record SHA-256 and retain the exact source or derived clip outside Git. Record the original PBF replication timestamp, the extract bounds and version, the profile and image digest, options for each build phase, and the clipped artifact digest. Keep the manifest with the immutable graph and solver run revisions. [Geofabrik Türkiye downloads](https://download.geofabrik.de/europe/turkey/)
- **Phase 1 extent.** For an urban pilot, start with an extract bbox `32.50,39.65,33.20,40.20` and a provisional accepted-stop envelope `32.65,39.79,33.02,40.05`, both in west, south, east, north order. These are pilot rectangles, not administrative boundaries. The padding accommodates some trips leaving the accepted-stop area. The city clip can still miss long detours or ties to the outer network. Audit edge routes against a wider extract before expanding the service area. For province-wide coverage, clip a verified, dated administrative polygon with a buffer and repeat the edge-route audit. Preserve complete ways and include turn restriction relations during clipping. [Osmium extract manual](https://docs.osmcode.org/osmium/latest/osmium-extract.html)
- **Smaller alternate input.** OpenStreetMap France lists a Central Anatolia extract at 116 MB and publishes an MD5 and replication state beside it. It is a rolling snapshot. Confirm the selected Ankara extent, check the upstream checksum, and retain the exact source bytes and timestamp. BBBike offers custom bbox or polygon PBF extracts and its inspected prebuilt list contains no Ankara entry. For a small smoke with an already published, dated source, a third-party repository provides the 16 February 2024 BBBike Ankara clip at 13.2 MB with MD5 `38b9f5785f84e038a947862a7ac90a16`. This older clip can exercise the integration. Use a recent graph for coverage and route QA. [OpenStreetMap France Türkiye extracts](https://download.openstreetmap.fr/extracts/europe/turkey/) · [BBBike extract help](https://extract.bbbike.org/extract.html) · [Prebuilt extract index](https://download.bbbike.org/osm/bbbike/) · [Archived Ankara test input](https://github.com/atesahmet0/Ankara-Open-Street-Map)
- **OSM editing API.** API v0.6 exposes a bounded `/map` read operation, with a node limit and incomplete relation membership possible. The official policy reserves the API for map editing and directs read-only and bulk data users to alternatives. Use the extract distribution sources above for the local routing smoke. [OSMF editing API policy](https://operations.osmfoundation.org/policies/api/) · [Bounding box API behavior](https://wiki.openstreetmap.org/wiki/API_v0.6#Retrieving_map_data_by_bounding_box:_GET_/api/0.6/map)

## Local reproducibility and checks

The local road smoke and PostGIS checks ran on 11 December 2026. The commands below use the preferred, more recent Geofabrik data. See [Observed results](#observed-results) for the smaller historical extract actually exercised.

The pinned OSRM release package supplies native `linux/arm64` and `linux/amd64` manifests. Use the same image for extract, partition, customize, and serve. Read-only serve mounts prevent a running instance from modifying the graph. Bind a host-exposed development port to loopback. Inside Compose, the API can use an internal service name and omit host publication entirely. [OSRM release package](https://github.com/Project-OSRM/osrm-backend/pkgs/container/osrm-backend/1481884518?tag=v26.11.0-debian) · [OSRM MLD quick start](https://github.com/Project-OSRM/osrm-backend/blob/v26.11.0/README.md)

The following sequence is for Bash, with Docker, Osmium, curl, jq and `shasum` installed. On Linux, `md5sum -c` and `sha256sum` are equivalents. Osmium is available as `osmium-tool` on Homebrew and Debian. Use a fresh directory on the host for each graph revision. The data download is a single country file from an extract distribution server. The runtime queries target the local instance. [Osmium installation](https://osmcode.org/osmium-tool/manual.html#installation) · [Homebrew osmium-tool](https://formulae.brew.sh/formula/osmium-tool)

```bash
set -euo pipefail
mkdir -p "${GEOROUTE_OSM_DIR:-$PWD/.local/osm/ankara-261201}"
cd "${GEOROUTE_OSM_DIR:-$PWD/.local/osm/ankara-261201}"
georoute_osm_source=https://download.geofabrik.de/europe/turkey
georoute_osm_file=turkey-261201.osm.pbf
georoute_osrm_image=ghcr.io/project-osrm/osrm-backend:v26.11.0-debian@sha256:e1929ae2818226284d7ef007329098a30851c11528ab3712bc9c8d68da78278b

curl --fail --location --retry 2 --output "$georoute_osm_file" \
  "$georoute_osm_source/$georoute_osm_file"
curl --fail --location --retry 2 --output "$georoute_osm_file.md5" \
  "$georoute_osm_source/$georoute_osm_file.md5"
if command -v md5sum >/dev/null 2>&1; then
  md5sum -c "$georoute_osm_file.md5"
else
  test "$(md5 -q "$georoute_osm_file")" = "$(awk 'NR == 1 {print $1}' "$georoute_osm_file.md5")"
fi
osmium --version
osmium fileinfo --json "$georoute_osm_file" > source-pbf.json
georoute_osm_date=$(osmium fileinfo --get header.option.osmosis_replication_timestamp "$georoute_osm_file")
time osmium extract --bbox 32.50,39.65,33.20,40.20 --strategy smart \
  --option types=multipolygon,restriction --set-bounds \
  --output ankara.osm.pbf "$georoute_osm_file"
shasum -a 256 "$georoute_osm_file" ankara.osm.pbf | tee SHA256SUMS

docker pull "$georoute_osrm_image"
time docker run --rm -v "$PWD:/data" "$georoute_osrm_image" \
  osrm-extract -t 2 -p /opt/car.lua --data_version "$georoute_osm_date" /data/ankara.osm.pbf
time docker run --rm -v "$PWD:/data" "$georoute_osrm_image" \
  osrm-partition -t 2 /data/ankara.osrm
time docker run --rm -v "$PWD:/data" "$georoute_osrm_image" \
  osrm-customize -t 2 /data/ankara.osrm
du -sh .
docker run --rm --detach --name georoute-ankara-smoke \
  --publish 127.0.0.1:5005:5000 -v "$PWD:/data:ro" "$georoute_osrm_image" \
  osrm-routed -t 2 --algorithm mld --max-table-size 100 /data/ankara.osrm
```

Use two illustrative public-street coordinates in Ankara. The 150 m snap radius here is a pilot test parameter that must be calibrated using surveyed or operator-confirmed access points. Candidate selection must preserve the original location and surface the snap displacement. If a location fails the check, move the example waypoint to a confirmed car-accessible point and record the changed coordinates. [OSRM v26.11.0 HTTP API](https://github.com/Project-OSRM/osrm-backend/blob/v26.11.0/docs/http.md)

```bash
georoute_osrm=http://127.0.0.1:5005
georoute_pair='32.85410,39.92083;32.86220,39.93350'
curl --fail --silent --show-error --retry 5 --retry-connrefused --max-time 10 \
  "$georoute_osrm/table/v1/driving/$georoute_pair?annotations=duration,distance&radiuses=150;150" \
  | tee table.json \
  | jq -e '(.code == "Ok") and (.distances | length == 2) and (.durations | length == 2)
    and (.distances[0][1] > 0 and .distances[1][0] > 0)
    and (.durations[0][1] > 0 and .durations[1][0] > 0)'
curl --fail --silent --show-error --max-time 10 \
  "$georoute_osrm/route/v1/driving/$georoute_pair?geometries=geojson&overview=full&steps=false&radiuses=150;150" \
  | tee route.json \
  | jq -e '(.code == "Ok") and (.routes[0].distance > 0 and .routes[0].duration > 0)
    and (.routes[0].geometry.type == "LineString")
    and (.routes[0].geometry.coordinates | length > 2)'
curl --silent --show-error --max-time 10 \
  "$georoute_osrm/nearest/v1/driving/0,0?number=1&radiuses=50" \
  | jq -e '.code == "NoSegment"'
docker stats --no-stream georoute-ankara-smoke
docker stop georoute-ankara-smoke
```

Measure each stage separately. Record PBF/graph bytes, build wall time, peak container working set or cgroup peak, idle and warmed serving memory, and warm/cold Table and Route timings for the same graph revision. Include host CPU, architecture, VM RAM, thread count, request sizes and concurrency. For a disconnected-pair integration test, use a small synthetic graph with two disjoint drivable components and bounded radii. Both points must snap to their own components and at least one directed matrix cell must remain `null`. The synthetic case isolates this condition from the Ankara graph’s evolving coverage.

## Road data contract

| Surface | Phase 1 behavior |
| --- | --- |
| Input | Validate finite WGS84 coordinates and supported envelope before any provider call. Unresolved addresses stay in **Konum doğrulanmalı**. Store original and snapped points separately with snap displacement in meters, original input source, profile and graph revision. For OSRM v26.11.0, use bounded `Nearest` for preflight and pass the same radius policy to the matrix and route. Snapping can still select a parallel, divided, or access-controlled road. Treat proximity as advisory and preserve operator confirmation. |
| Matrix | `Table` returns row-major durations in seconds and distances in meters with `annotations=duration,distance`. Distances correspond to paths chosen under the car profile’s routing cost. Persist both matrices with explicit origin and destination stop IDs. Preserve direction, including unequal one-way costs. Model the matrix as a road travel estimate without traffic. Convert to solver integer units explicitly and round only for presentation wherever the solver supports exact values. |
| Matrix limits | `--max-table-size 100` admits up to 10,000 source × destination cells in this version. A dense matrix of 100 total points fits. Count distinct depot/start/end locations toward this budget. For example, 98 deliveries plus two distinct depot points make 100 points and 10,000 cells. The API should cap each plan and reject excess with a clear scope message before dispatch. If the product needs a higher verified cap, use bounded source × destination blocks, retain exact row/column mapping, cap concurrency, and ensure every block uses the same graph, profile, and eligible snaps. Rectangular blocks and JSON POST avoid GET URI limits and still obey server cell and body limits. Batching can alter snap selection in rare graph-component edge cases. Compare batched and unbatched results on representative inputs before enabling it. |
| Unreachable | A radius failure gives `NoSegment`. A valid matrix can have `null` for a disconnected or directionally unavailable arc. Preserve null as forbidden travel in the solver and exclude a stop for road connectivity only when the evidence supports it. For one depot, lack of all outbound or all required return paths to the depot can justify that classification. With multiple permitted starts and ends, evaluate feasible start–stop–end reachability by vehicle. An isolated stop merits **Yol bağlantısı bulunamadı** with graph scope. Other null arcs can coexist with a feasible plan. |
| Provider errors | Distinguish unsupported scope, invalid points, `NoSegment`, `NoTable`, `TooBig`, route-level `NoRoute`, and transport timeout/unavailability. Treat `NoTable` without pair evidence as a request or graph failure. Preserve input and the last run result. Retry transient failures with a finite budget. Disable OSRM `fallback_speed` in road mode so unreachable cells remain detectable. Keep any explicit schematic/demo run and its results identifiable as synthetic, with no fabricated road metrics. |
| Geometry | Request `Route` with the assigned, ordered depot and delivery waypoints, `geometries=geojson&overview=full`. Route-level turn and snapping choices may produce different totals from pairwise Table costs. Expose which values the solver optimized and which values the displayed line measured. Check waypoint order and snap discontinuities. On a geometry failure, keep the feasible ordered result available and display **Yol geometrisi alınamadı**. Use **Yol ağı** on proven OSM-derived geometry and **Trafik verisi kullanılmadı** for this profile. |
| Privacy | Keep coordinates inside the deployment. Use POST for route/matrix when the pinned version supports it. Redact coordinates, geocoding inputs and precise delivery details from routine logs, including GET URL logs. Controlled example coordinates are separate from customer data. |

The tagged implementation contains MLD many-to-many distance propagation even though the Table documentation labels its distance examples “for CH.” Confirm both matrices on the pinned image. Stock `car.lua` is a generic car cost profile. A vehicle with height, weight, hazardous-cargo or other commercial restrictions requires a separately validated profile and new graphs. [OSRM Table source](https://github.com/Project-OSRM/osrm-backend/blob/v26.11.0/src/engine/plugins/table.cpp) · [MLD distance implementation](https://github.com/Project-OSRM/osrm-backend/blob/v26.11.0/src/engine/routing_algorithms/many_to_many_mld.cpp) · [OSRM server defaults](https://github.com/Project-OSRM/osrm-backend/blob/v26.11.0/src/tools/routed.cpp) · [OSRM car profile](https://github.com/Project-OSRM/osrm-backend/blob/v26.11.0/profiles/car.lua)

## PostGIS and coordinate reference systems

Use PostgreSQL 17 and PostGIS 3.7. PostGIS stores points and geometry, filters by map bounds, and measures snap or proximity distances. The routing graph lives independently. The upstream `postgis/postgis` image documents amd64 support. The project builds on the official multiarch `postgres:17-trixie` image pinned by digest and installs its PGDG `postgresql-17-postgis-3` package pinned to `3.7.0+dfsg-3.pgdg13+1`. Alembic enables the extension. The Compose database health probe connects by TCP and API readiness queries the extension. [Dockerfile](../infra/postgis/Dockerfile) · [Upstream PostGIS image architecture](https://github.com/postgis/docker-postgis#versions) · [Official PostgreSQL image architectures](https://github.com/docker-library/official-images/blob/master/library/postgres) · [PostgreSQL Apt architectures](https://www.postgresql.org/download/linux/debian/)

- Store original and snapped positions as `geometry(Point,4326)` and road lines as `geometry(LineString,4326)`. A geometry can remain null for outcomes without an available line. Construct using `ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)`. Geometry X is longitude and Y is latitude. GeoJSON and the OSRM request coordinates explicitly follow `[longitude, latitude]`. Use consistent field names and validate at ingress to catch swaps that pass global range checks.
- Use GiST on geometry columns used for spatial filters, with `ST_Intersects` against a 4326 bounds polygon. Use `ST_DWithin(point::geography, query::geography, meters)` for geodesic proximity. Add a matching expression GiST index if meter-radius queries become frequent. Use `ST_Transform(geom, 32636)` for a local metric analysis appropriate to Ankara and `ST_Transform(geom, 3857)` for a Web Mercator rendering layer that requires it. SRID 4326 geometry calculations return degrees, and Web Mercator is unsuitable for trustworthy measured trip distance. Use OSRM meters for network distance.
- PostGIS verification should insert a known Ankara coordinate, round-trip it through GeoJSON, assert longitude and latitude order, check a known `ST_DWithin` positive and negative case in meters, and verify bounds filtering works with a GiST index. Test imported coordinates on the bounds and outside them. [PostGIS spatial data management](https://postgis.net/docs/using_postgis_dbmanagement.html) · [ST_DWithin](https://postgis.net/docs/ST_DWithin.html) · [ST_AsGeoJSON](https://postgis.net/docs/ST_AsGeoJSON.html) · [GeoJSON RFC 7946](https://www.rfc-editor.org/rfc/rfc7946) · [EPSG:32636](https://epsg.io/32636)

## Basemap, attribution and geocoding

- **Local basemap.** Use a licensed Ankara subset from a dated Protomaps PMTiles basemap build with MapLibre. The published archive supports authorized bbox subset extraction and its data attribution. Serve the subset with HTTP byte-range support through the local stack and host allowed style, font and sprite assets locally. Verify a local byte-range request returns HTTP 206 and verify a common Ankara zoom can render with the public network disconnected. Verify Turkish glyph rendering and capture the basemap archive, style version and separate attribution. Geofabrik’s experimental Shortbread MBTiles is another downloadable option with a compatible style/server. Its listed Türkiye archive is approximately 918 MB, so an Ankara-sized PMTiles package is the leaner candidate. [Protomaps subset extraction](https://docs.protomaps.com/guide/getting-started) · [Basemap downloads and licensing](https://docs.protomaps.com/basemaps/downloads) · [MapLibre PMTiles integration](https://docs.protomaps.com/pmtiles/maplibre) · [Geofabrik Türkiye downloads](https://download.geofabrik.de/europe/turkey/)
- **Public infrastructure.** OSMF raster tiles and vector tiles each have service policies. The no-cost reproducible path uses local assets. No background tile harvesting, prefetch, caching proxy, or CI dependency on OSMF tile servers. No automatic fallback to the public OSRM demo. For address intake, use explicit coordinates or operator confirmation for Phase 1. Bulk address processing and customer addresses should stay out of public Nominatim. [OSMF raster policy](https://operations.osmfoundation.org/policies/tiles/) · [OSMF vector policy](https://operations.osmfoundation.org/policies/vector/) · [OSRM demo policy](https://github.com/Project-OSRM/osrm-backend/wiki/Api-usage-policy) · [Nominatim policy](https://operations.osmfoundation.org/policies/nominatim/)
- **Attribution.** Use visible **© OpenStreetMap contributors** linking to the OSM copyright page, including on appropriate exports. Show basemap vendor/dataset attribution where applicable and use distinct provenance labels for geocoding, road geometry, optimizer, and traffic in the product. Keep OSM-derived artifacts and the supplier license notices separate from customer delivery records and application code. Before distributing an OSM-derived database, assess ODbL share-alike and access obligations for that artifact. Record independent licenses for style, glyphs and sprites. [OSM copyright and license](https://www.openstreetmap.org/copyright) · [OSMF attribution guidelines, including routing](https://osmfoundation.org/wiki/Licence/Attribution_Guidelines)

## Alternatives and operating budget

| Alternative | Fit for GeoRoute |
| --- | --- |
| OSRM CH | Local and supported in the same pinned image. Replaces partition/customize with contract and serves with `--algorithm ch`. Reconsider if representative Ankara benchmarks show a meaningful matrix or memory advantage and the required route/table behavior holds. [OSRM pipelines](https://github.com/Project-OSRM/osrm-backend/blob/v26.11.0/README.md) |
| Valhalla | Self-hosted OSM routing with runtime costing and matrix support. Candidate for richer vehicle or multimodal requirements. Adds graph tile/configuration operations and needs independent benchmarking and reachability checks. [Valhalla project](https://github.com/valhalla/valhalla) · [Valhalla Matrix API](https://valhalla.github.io/valhalla/api/matrix/) |
| GraphHopper | Java-based self-hosted routing and customizable profiles. Treat the hosted Matrix/Route Optimization APIs as independently licensed services. Verify local edition requirements and matrix integration before substituting for OSRM. [GraphHopper local routing](https://github.com/graphhopper/graphhopper) · [GraphHopper Matrix API](https://docs.graphhopper.com/openapi/matrices) |
| openrouteservice | Offers local direction, snapping and matrix endpoints and profile options. Adds a JVM and graph-build sizing. Consider when a required profile is demonstrated locally with the needed resources. [openrouteservice Docker](https://giscience.github.io/openrouteservice/run-instance/running-with-docker) · [Resource guidance](https://giscience.github.io/openrouteservice/run-instance/system-requirements) |

Local components and freely distributable inputs require no metered service calls. Storage, network transfer and developer time still matter.

| Evidence level | Resource observations |
| --- | --- |
| Observed | Development host reports Darwin arm64 and about 28 GiB free at initial inspection. The project lead verified Docker client and daemon 29.8.1. jq is installed. Native Osmium and OSRM executables were absent from PATH. Geofabrik listed the dated source at 625 MB and its country-level Shortbread archive at 918 MB. These are catalog sizes. |
| Estimated starting allocation | For an urban clip, reserve 4 GiB Docker memory, 2 vCPUs and 5 GiB free disk for source, tooling, intermediates and the graph. Budget 6–8 GiB of available host RAM for the standalone Osmium clipping stage and run it before starting the service stack. Osmium's memory usage also depends on the highest node ID in the country input. Keep storage for two graph revisions during updates. Country-wide OSRM preprocessing can have a substantially higher peak. These are budgeting assumptions with no runtime guarantee. [Osmium memory use](https://docs.osmcode.org/osmium/latest/osmium-extract.html#memory-usage) |
| Verification gate | Record the clip size and measured build/serve resources and timings with the first QA run. Exercise 3, 25 and 100 matrix points including depot points. Record cold and warm timings and distinguish route-network smoke, matrix load, WGS84 persistence, offline basemap and solver integration. Block rollout of real-road mode for a graph revision that fails link coverage or any required check. |

## Observed results

- Docker 29.8.1 on Linux aarch64, eight VM CPUs, about 3.82 GiB VM memory. OSRM Debian 26.11.0 used two threads, stock passenger-car profile and MLD. The Ankara BBBike extract dated 16 February 2024 matched MD5 `38b9f5785f84e038a947862a7ac90a16` and SHA-256 `b7f5f8c19f11414b569838ed8f7599ce5335b43cf6d03443d5eb78aa6f3ef847`. The PBF was about 13 MiB and generated artifacts about 145 MiB on disk. After the two-point Table request, one `docker stats --no-stream` sample showed 106.7 MiB for the serving container. Build peak and sustained load were not measured. The dated country download timed out and the OSM France regional URL returned HTTP 502. [Archived Ankara input](https://github.com/atesahmet0/Ankara-Open-Street-Map)
- `Table` at the two documented Ankara points returned A → B **2372.8 m / 171.4 s** and B → A **2901.8 m / 188.6 s**. `Route` for A → B returned the same distance and duration and a GeoJSON `LineString` with 117 coordinate positions. The bounded `Nearest` check outside the graph returned `NoSegment`. These values are historical-graph smoke observations without live traffic. A correctly snapped disconnected matrix cell, newer citywide coverage and full-scale performance remain to be tested.
- PostgreSQL 17.12 reported PostGIS 3.7 and revision `0001_postgis`. Spatial SQL returned `{"type":"Point","coordinates":[32.85,39.93]}`, SRID 4326 and expected near/far results at a 20 m tolerance. Geographic persistence for application delivery records and a packaged offline basemap are later work.

## Phase 2 local routing and basemap

The local demo uses the verified BBBike Ankara snapshot dated **2024-02-16**. The dated Geofabrik Türkiye transfer was incomplete and the OpenStreetMap France input returned HTTP 502 during Phase 1. This slice reused the exact checked Ankara bytes. Current network coverage remains a separate validation gate. The same source now also produces an ODbL Ankara basemap packaged under `frontend/public/basemap/`. [Archived PBF](https://github.com/atesahmet0/Ankara-Open-Street-Map) · [Attribution and data license](../frontend/public/basemap/ATTRIBUTION.md) · [Reproduction commands](../infra/routing/README.md)

- The bundled style and GeoJSON are served by the web app. They need no tile, sprite, glyph, or geocoding requests over the public network. Selected OSM road classes, generalized land-use polygons, parks, woods and water are clipped to `[32.57, 39.73, 33.04, 40.09]`. Smaller neighborhood details are omitted for size. This rectangle includes the depot and all coordinates of the 100-delivery synthetic scenario. The basemap conveys context. Route geometry and metrics come from OSRM and have separate provenance.
- The reproducible generator built **18,697 features**, **5,311,272 bytes** and **962,729 bytes when gzipped**. It skipped 18 incomplete input geometries. A repeated build produced identical bytes, SHA-256 `cfec6d613f15283f5caf30118c288bb4338f492124809e61ce9880caf677adbc`. MapLibre's style validator reported no errors.
- The selected Compose road service uses OSRM v26.11.0 MLD, stock `car.lua`, 501 matrix points and 502 route waypoints. The adapter submits POST JSON for Nearest, Table and Route. It applies a 150 m snap radius and batches Nearest at 10, preserving original matrix indexes for unsnappable locations. It sends both Table annotations in the same call and preserves direction and paired nulls. The integer API rounds nonnegative distances and durations to the nearest meter or second, ties upward. Unsupported sizes, missing units/cells, inconsistent null masks and invalid costs are provider failures. The adapter disables external proxying, redirects and fallback speeds. A graph date returned by OSRM must match `GEOROUTE_ROAD_DATA_DATE`. The Phase 1 graph may lack embedded `data_version`, so maintain the URL, graph files and configured date together when replacing it.
- Live results on the pinned graph using the local Python adapter. A → B was 2,373 m and 171 s. B → A was 2,902 m and 189 s. The returned line contained 117 positions. The point at `[0,0]` stayed unsnappable, its matrix row and column stayed null in place, and its route geometry was unavailable.

| Warm single request | Input | Matched | Null cells in distance matrix | End-to-end time |
| --- | --- | ---: | ---: | ---: |
| 10 locations | First 10 points of synthetic scenario, depot first | 10 | 0 | 0.017 s |
| 50 locations | First 50 points of the same input | 50 | 0 | 0.086 s |
| 101 locations | One depot and all 100 synthetic deliveries | 96 | 985 | 0.146 s |
| 501 locations | One existing major/collector road vertex per 0.005° × 0.004° grid cell in central Ankara, 501 sampled cells | 501 | 0 | 1.518 s |

Times include snap preflight, Table and client validation on the Docker ARM64 test environment. The 501-location road sample tests the request limit. A separate 501-point experiment used sub-4 m variations of the synthetic fixture points and observed 319 negative fractional distance costs from OSRM MLD. The adapter rejected that result as a provider failure. A later graph or profile needs to pass both the distributed and near-coincident cases before advertising general 501-location support. Negative cells must not be silently converted to zero or treated as proven no-route cells. These examples do not establish sustained load, browser performance or production traffic behavior.
