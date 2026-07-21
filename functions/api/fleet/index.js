// functions/api/fleet/index.js
// GET  /api/fleet        -> list all aircraft
// (Create is handled by PUT /api/fleet/:tail with a new tail — see [tail].js)

export async function onRequestGet(context) {
  const { env } = context;
  const { results } = await env.DB.prepare('SELECT * FROM fleet ORDER BY tail ASC').all();
  const fleet = (results || []).map(rowToAircraft);
  return json(fleet);
}

function rowToAircraft(row) {
  return {
    tail: row.tail,
    icao24: row.icao24 || '',
    serialNumber: row.serial_number || '',
    manufacturer: row.manufacturer || '',
    type: row.type || '',
    manufactureYear: row.manufacture_year || '',
    seatingCapacity: row.seating_capacity || '',
    maxTakeoffWeight: row.max_takeoff_weight || '',
    serviceCeiling: row.service_ceiling || '',
    maxCruiseSpeed: row.max_cruise_speed || '',
    range: row.range || '',
    engineManufacturer: row.engine_manufacturer || '',
    engineModel: row.engine_model || '',
    totalThrust: row.total_thrust || '',
    photoUrl: row.photo_url || '',
    photoFile: row.photo_file || '',
    photoCaption: row.photo_caption || 'Add aircraft image here',
    notes: row.notes || '',
  };
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}
