# Kerala priority locations

The compressed index `kerala.json.gz` contains facility points and outer boundaries derived from [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), distributed under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Source data came from the [Kerala extract by OpenStreetMap France](https://download.openstreetmap.fr/extracts/asia/india/kerala-latest.osm.pbf) dated 17 December 2026.

Each entry stores a facility type, optional name and an array of latitude and longitude pairs. A single point represents a mapped node. Areas use outer rings. School and hospital buildings can be mapped individually within a larger campus, so the number of entries is not a count of institutions. Coverage depends on local contributors.

To regenerate the index, install the Python package `osmium`, download the extract and run `python scripts/facilities.py path/to/kerala-latest.osm.pbf` from the project folder. Restart the server after replacing the index. The app can use the packaged index without Python.
