"""Render one transparent catalogue PNG for each shipped GLB."""
import os
import bpy
from mathutils import Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../..'))
DEST = os.path.join(ROOT, 'public/assets/thumbnails')
ASSETS = ('anubias', 'cryptocoryne', 'vallisneria', 'river-stone', 'slate-stone', 'driftwood', 'neon-tetra')

os.makedirs(DEST, exist_ok=True)
for asset_id in ASSETS:
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete(use_global=False)
    bpy.ops.import_scene.gltf(filepath=os.path.join(ROOT, 'public/assets', asset_id + '.glb'))
    objects = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    min_v = Vector((min((o.matrix_world @ Vector(corner))[0] for o in objects for corner in o.bound_box), min((o.matrix_world @ Vector(corner))[1] for o in objects for corner in o.bound_box), min((o.matrix_world @ Vector(corner))[2] for o in objects for corner in o.bound_box)))
    max_v = Vector((max((o.matrix_world @ Vector(corner))[0] for o in objects for corner in o.bound_box), max((o.matrix_world @ Vector(corner))[1] for o in objects for corner in o.bound_box), max((o.matrix_world @ Vector(corner))[2] for o in objects for corner in o.bound_box)))
    center = (min_v + max_v) * .5
    extent = max(max_v - min_v)
    bpy.ops.object.light_add(type='AREA', location=(center.x-.6, center.y-.8, center.z+.8))
    key=bpy.context.object; key.data.energy=75; key.data.shape='DISK'; key.data.size=max(.18, extent*2.7)
    bpy.ops.object.light_add(type='AREA', location=(center.x+.5, center.y+.3, center.z+.42))
    fill=bpy.context.object; fill.data.energy=32; fill.data.size=max(.13, extent*1.8)
    bpy.ops.object.camera_add(location=(center.x, center.y-max(.28, extent*3.0), center.z+extent*.75))
    cam=bpy.context.object; bpy.context.scene.camera=cam
    cam.rotation_euler=(center-cam.location).to_track_quat('-Z','Y').to_euler(); cam.data.type='ORTHO'; cam.data.ortho_scale=max(.09, extent*1.42)
    scene=bpy.context.scene; scene.render.engine='BLENDER_EEVEE'; scene.render.resolution_x=384; scene.render.resolution_y=384; scene.render.resolution_percentage=100
    scene.render.image_settings.file_format='PNG'; scene.render.image_settings.color_mode='RGBA'; scene.render.film_transparent=True
    for name in dir(scene.render):  # keep dates and file names out of the image metadata
        if name.startswith('use_stamp_'): setattr(scene.render, name, False)
    scene.world.color=(0,0,0); scene.render.filepath=os.path.join(DEST, asset_id+'.png')
    bpy.ops.render.render(write_still=True)
    print(scene.render.filepath)
