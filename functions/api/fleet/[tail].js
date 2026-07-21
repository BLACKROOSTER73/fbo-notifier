// functions/api/fleet/[tail].js
// PUT    /api/fleet/:tail  -> create or update an aircraft record (admin only)
// DELETE /api/fleet/:tail  -> delete an aircraft record (admin only)

import { requireAdmin } from '../_auth.js';

export async function onRequestPut(context) {
  const { request, env, params } = context;
  const authError = await requireAdmin(request, env);
  if (authError) return authError;

  const tail = String(params.tail || '').toUpperCase().trim();
  if (!tail) return json({ error: 'Tail number required' }, 400);

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON body' }, 400);
  }

  await env.DB.prepare(
    `INSERT INTO fleet (
      tail, icao24, serial_number, manufacturer, type, manufacture_year,
      seating_capacity, max_takeoff_weight, service_ceiling, max_cruise_speed,
      range, engine_manufacturer, engine_model, total_thrust, photo_url,
      photo_file, photo_caption, notes, updated_at
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(tail) DO UPDATE SET
      icao24 = excluded.icao24,
      serial_number = excluded.serial_number,
      manufacturer = excluded.manufacturer,
      type = excluded.type,
      manufacture_year = excluded.manufacture_year,
      seating_capacity = excluded.seating_capacity,
      max_takeoff_weight = excluded.max_takeoff_weight,
      service_ceiling = excluded.service_ceiling,
      max_cruise_speed = excluded.max_cruise_speed,
      range = excluded.range,
      engine_manufacturer = excluded.engine_manufacturer,
      engine_model = excluded.engine_model,
      total_thrust = excluded.total_thrust,
      photo_url = excluded.photo_url,
      photo_file = excluded.photo_file,
      photo_caption = excluded.photo_caption,
      notes = excluded.notes,
      updated_at = excluded.updated_at`
  )
    .bind(
      tail,
      body.icao24 || '',
      body.serialNumber || '',
      body.manufacturer || '',
      body.type || '',
      body.manufactureYear || '',
      body.seatingCapacity || '',
      body.maxTakeoffWeight || '',
      body.serviceCeiling || '',
      body.maxCruiseSpeed || '',
      body.range || '',
      body.engineManufacturer || '',
      body.engineModel || '',
      body.totalThrust || '',
      body.photoUrl || '',
      body.photoFile || '',
      body.photoCaption || 'Add aircraft image here',
      body.notes || '',
      Date.now()
    )
    .run();

  return json({ ok: true, tail });
}

export async function onRequestDelete(context) {
  const { request, env, params } = context;
  const authError = await requireAdmin(request, env);
  if (authError) return authError;

  const tail = String(params.tail || '').toUpperCase().trim();
  if (!tail) return json({ error: 'Tail number required' }, 400);

  await env.DB.prepare('DELETE FROM fleet WHERE tail = ?').bind(tail).run();
  return json({ ok: true, tail });
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}
