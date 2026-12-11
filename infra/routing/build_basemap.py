"""Clip general-purpose Ankara context from a local OSM PBF into RFC 7946 GeoJSON."""

import argparse
import json
from pathlib import Path

import osmium
from shapely import box, from_wkb, make_valid, set_precision
from shapely.geometry import mapping
from shapely.geometry.polygon import orient

ANKARA_BOUNDS = (32.57, 39.73, 33.04, 40.09)
ROAD_KIND = {
    "motorway": "major",
    "trunk": "major",
    "primary": "major",
    "secondary": "collector",
    "tertiary": "collector",
    "unclassified": "local",
    "residential": "local",
    "living_street": "local",
}


def components(geometry, allowed):
    if geometry.is_empty:
        return
    if geometry.geom_type in allowed:
        yield geometry
    elif hasattr(geometry, "geoms"):
        for part in geometry.geoms:
            yield from components(part, allowed)


def round_coordinates(coordinates):
    if isinstance(coordinates[0], (int, float)):
        return [round(value, 5) for value in coordinates]
    return [round_coordinates(part) for part in coordinates]


class AnkaraBasemap(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.bounds = box(*ANKARA_BOUNDS)
        self.factory = osmium.geom.WKBFactory()
        self.features = []
        self.invalid_geometries = 0

    def add(self, geometry, kind, osm_id, *, polygons=False):
        if not geometry.is_valid:
            geometry = make_valid(geometry)
        geometry = geometry.intersection(self.bounds).simplify(0.000025, preserve_topology=True)
        geometry = set_precision(geometry, 0.00001)
        allowed = {"Polygon"} if polygons else {"LineString"}
        for part in components(geometry, allowed):
            if polygons and part.area < (0.00000015 if kind == "water" else 0.00000125):
                continue
            if not polygons and part.length < (0.003 if kind == "local" else 0.00025):
                continue
            if polygons:
                part = orient(part, sign=1)
            encoded = mapping(part)
            encoded["coordinates"] = round_coordinates(encoded["coordinates"])
            self.features.append({
                "type": "Feature",
                "properties": {"kind": kind, "osmId": osm_id},
                "geometry": encoded,
            })

    def way(self, way):
        highway = way.tags.get("highway", "").removesuffix("_link")
        kind = ROAD_KIND.get(highway)
        if way.tags.get("waterway") in ("river", "canal", "stream"):
            kind = "waterway"
        if kind is None:
            return
        try:
            geometry = from_wkb(bytes.fromhex(self.factory.create_linestring(way)))
        except (osmium.InvalidLocationError, RuntimeError):
            self.invalid_geometries += 1
            return
        self.add(geometry, kind, f"way/{way.id}")

    def area(self, area):
        natural = area.tags.get("natural")
        landuse = area.tags.get("landuse")
        if natural in ("water", "wetland") or area.tags.get("waterway") == "riverbank":
            kind = "water"
        elif natural == "wood" or landuse == "forest" or area.tags.get("leisure") == "park":
            kind = "green"
        elif landuse == "residential":
            kind = "built"
        else:
            return
        try:
            geometry = from_wkb(bytes.fromhex(self.factory.create_multipolygon(area)))
        except (osmium.InvalidLocationError, RuntimeError):
            self.invalid_geometries += 1
            return
        osm_type = "way" if area.from_way() else "relation"
        self.add(geometry, kind, f"{osm_type}/{area.orig_id()}", polygons=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("osm_pbf", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()

    handler = AnkaraBasemap()
    handler.apply_file(str(args.osm_pbf), locations=True)
    if not handler.features:
        parser.error("the OSM extract produced no Ankara features")
    with args.output.open("w", encoding="utf-8") as file:
        file.write('{"type":"FeatureCollection","features":[\n')
        for index, feature in enumerate(handler.features):
            if index:
                file.write(",\n")
            file.write(json.dumps(feature, separators=(",", ":"), allow_nan=False))
        file.write("\n]}\n")
    print(f"{len(handler.features):,} features, {args.output.stat().st_size:,} bytes")
    print(f"Skipped {handler.invalid_geometries:,} incomplete input ways or areas")


if __name__ == "__main__":
    main()
