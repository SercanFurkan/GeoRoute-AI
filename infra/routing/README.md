# Local Ankara road graph and basemap

The development graph and bundled basemap start from the same BBBike Ankara OpenStreetMap snapshot, dated **2024-02-16**. It is a historic pilot dataset. See the [GIS record](../../docs/GEOSPATIAL_FEASIBILITY.md#phase-2-local-routing-and-basemap) for sources, footprint, limits, and measured evidence.

## Road graph

From the repository root, obtain the source once and verify its SHA-256. The PBF and graph stay under the ignored local data directory.

```sh
mkdir -p .local/gis
curl -fL --output .local/gis/ankara-20240216.osm.pbf \
  https://raw.githubusercontent.com/atesahmet0/Ankara-Open-Street-Map/main/ankara.osm.pbf
printf '%s\n' 'b7f5f8c19f11414b569838ed8f7599ce5335b43cf6d03443d5eb78aa6f3ef847  .local/gis/ankara-20240216.osm.pbf' \
  | shasum -a 256 --check
```

With routing stopped, build the graph using the same image pinned in Compose.

```sh
georoute_image=ghcr.io/project-osrm/osrm-backend:v26.11.0-debian@sha256:e1929ae2818226284d7ef007329098a30851c11528ab3712bc9c8d68da78278b
docker run --rm -v "$PWD/.local/gis:/data" "$georoute_image" sh -ec '
  osrm-extract -t 2 -p /opt/car.lua --data_version 2024-02-16 /data/ankara-20240216.osm.pbf
  osrm-partition -t 2 /data/ankara-20240216.osrm
  osrm-customize -t 2 /data/ankara-20240216.osrm
'
docker compose --env-file .env.example --profile routing up -d routing
```

The API reaches Compose OSRM via `http://routing:5000`. A host API process uses `GEOROUTE_ROUTING_URL=http://127.0.0.1:15001` and `GEOROUTE_ROAD_DATA_DATE=2024-02-16`. Rebuild and update both graph basename and data-date settings together when replacing the source.

## Static basemap

The generated GeoJSON and MapLibre style live in [frontend/public/basemap](../../frontend/public/basemap/). Regeneration uses a Python 3.13 environment separate from the application.

```sh
python3.13 -m venv .local/basemap-venv
.local/basemap-venv/bin/python -m pip install -r infra/routing/requirements-basemap.txt
.local/basemap-venv/bin/python infra/routing/build_basemap.py \
  .local/gis/ankara-20240216.osm.pbf frontend/public/basemap/ankara.geojson
```

The browser reads `/basemap/style.json` and `/basemap/ankara.geojson` from the web app origin. The bundled basemap uses selected, generalized roads, land-use, parks, wooded areas and water features. Set the style metadata and [attribution record](../../frontend/public/basemap/ATTRIBUTION.md) when generating a different snapshot.
