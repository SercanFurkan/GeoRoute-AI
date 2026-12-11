import json
from pathlib import Path
import subprocess
import sys
import unittest


SCRIPT = Path(__file__).with_name("generate_ankara.py")
FIXTURE = SCRIPT.parents[2] / "data" / "demo" / "ankara-100.json"


class AnkaraScenarioTest(unittest.TestCase):
    def generate(self, *args: str) -> bytes:
        result = subprocess.run(
            [sys.executable, str(SCRIPT), *args], capture_output=True, check=False
        )
        self.assertEqual(result.returncode, 0, result.stderr.decode())
        return result.stdout

    def test_requested_scale_controls_deliveries_and_vehicles(self) -> None:
        for deliveries, vehicles in ((10, 1), (50, 3), (100, 5), (500, 25)):
            with self.subTest(deliveries=deliveries):
                scenario = json.loads(self.generate("--deliveries", str(deliveries)))
                self.assertEqual(len(scenario["deliveries"]), deliveries)
                self.assertEqual(len(scenario["vehicles"]), vehicles)

    def test_default_scenario_matches_the_committed_fixture(self) -> None:
        generated = self.generate()
        self.assertEqual(generated, self.generate())
        self.assertTrue(FIXTURE.is_file(), "Missing committed Ankara demo fixture")
        self.assertEqual(generated, FIXTURE.read_bytes())

    def test_seed_changes_delivery_points(self) -> None:
        original = json.loads(self.generate())
        alternate = json.loads(self.generate("--seed", "11"))
        self.assertEqual(alternate["seed"], 11)
        self.assertNotEqual(
            original["deliveries"][0]["location"], alternate["deliveries"][0]["location"]
        )

    def test_default_scenario_has_synthetic_locations_and_valid_constraints(self) -> None:
        scenario = json.loads(self.generate())
        deliveries = scenario["deliveries"]
        vehicles = scenario["vehicles"]

        self.assertEqual(scenario["data_source"], "synthetic")
        self.assertEqual(scenario["timezone"], "Europe/Istanbul")
        self.assertEqual(len({delivery["id"] for delivery in deliveries}), 100)
        self.assertEqual(len({vehicle["id"] for vehicle in vehicles}), 5)
        self.assertEqual(len({delivery["district"] for delivery in deliveries}), 5)
        locations = {
            (delivery["location"]["latitude"], delivery["location"]["longitude"])
            for delivery in deliveries
        }
        self.assertEqual(len(locations), 100)
        windows = {
            (delivery["window_start_seconds"], delivery["window_end_seconds"])
            for delivery in deliveries
        }
        self.assertGreater(len(windows), 1)

        for vehicle in vehicles:
            self.assertEqual(vehicle["start_depot_id"], scenario["depot"]["id"])
            self.assertEqual(vehicle["end_depot_id"], scenario["depot"]["id"])
            self.assertLess(vehicle["shift_start_seconds"], vehicle["shift_end_seconds"])

        for delivery in deliveries:
            self.assertTrue(39.8 < delivery["location"]["latitude"] < 40.05)
            self.assertTrue(32.5 < delivery["location"]["longitude"] < 33.05)
            self.assertGreater(delivery["demand_units"], 0)
            self.assertGreater(delivery["service_seconds"], 0)
            window_start = delivery["window_start_seconds"]
            window_end = delivery["window_end_seconds"]
            latest_service_finish = window_end + delivery["service_seconds"]
            self.assertLess(window_start, window_end)
            eligible_vehicles = [
                vehicle
                for vehicle in vehicles
                if vehicle["capacity_units"] >= delivery["demand_units"]
                and vehicle["shift_start_seconds"] <= window_start
                and latest_service_finish <= vehicle["shift_end_seconds"]
            ]
            self.assertTrue(eligible_vehicles)
