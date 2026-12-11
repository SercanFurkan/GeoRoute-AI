"""Emit a versioned, synthetic Ankara delivery scenario as JSON."""

import argparse
import json
from random import Random
import sys


DEFAULT_SEED = 20261211
FLEET_SIZE = {10: 1, 50: 3, 100: 5, 500: 25}

# Approximate district cluster centers in integer WGS84 microdegrees.
DISTRICTS = (
    ("Yenimahalle", 39_966_000, 32_732_000),
    ("Keçiören", 39_978_000, 32_850_000),
    ("Altındağ", 39_944_000, 32_875_000),
    ("Çankaya", 39_884_000, 32_851_000),
    ("Etimesgut", 39_960_000, 32_678_000),
)
WINDOWS = ((30_600, 54_000), (32_400, 57_600), (34_200, 61_200))
JITTER_RADIUS = 6_000
JITTER_WIDTH = 2 * JITTER_RADIUS + 1


def location(latitude: int, longitude: int) -> dict[str, float]:
    return {"latitude": latitude / 1_000_000, "longitude": longitude / 1_000_000}


def generate(count: int, seed: int) -> dict:
    random = Random(seed)
    depot = {"id": "DEP-ANK-01", "location": location(39_941_000, 32_765_000)}
    vehicles = [
        {
            "id": f"ANK-V-{number:02d}",
            "start_depot_id": depot["id"],
            "end_depot_id": depot["id"],
            "capacity_units": 120,
            "shift_start_seconds": 28_800,
            "shift_end_seconds": 64_800,
        }
        for number in range(1, FLEET_SIZE[count] + 1)
    ]
    deliveries = []
    for district, latitude, longitude in DISTRICTS:
        offsets = random.sample(range(JITTER_WIDTH**2), count // len(DISTRICTS))
        for offset in offsets:
            latitude_offset, longitude_offset = divmod(offset, JITTER_WIDTH)
            window_start, window_end = random.choice(WINDOWS)
            deliveries.append(
                {
                    "id": f"ANK-D-{len(deliveries) + 1:03d}",
                    "district": district,
                    "location": location(
                        latitude + latitude_offset - JITTER_RADIUS,
                        longitude + longitude_offset - JITTER_RADIUS,
                    ),
                    "demand_units": random.randint(4, 6),
                    "service_seconds": random.choice((240, 360, 480)),
                    "window_start_seconds": window_start,
                    "window_end_seconds": window_end,
                }
            )

    return {
        "schema_version": 1,
        "scenario_id": f"ankara-{count}-{seed}",
        "data_source": "synthetic",
        "seed": seed,
        "service_date": "2026-12-14",
        "timezone": "Europe/Istanbul",
        "depot": depot,
        "vehicles": vehicles,
        "deliveries": deliveries,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--deliveries", type=int, choices=FLEET_SIZE, default=100)
    parser.add_argument("--seed", type=int, default=DEFAULT_SEED)
    args = parser.parse_args()
    output = json.dumps(generate(args.deliveries, args.seed), ensure_ascii=False, indent=2)
    sys.stdout.buffer.write((output + "\n").encode("utf-8"))


if __name__ == "__main__":
    main()
