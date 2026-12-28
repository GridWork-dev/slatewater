"""Export GLBs from existing editable Blender sources without saving them.

The build opens each .blend in an isolated factory-startup Blender process. It
duplicates the renderable source objects, converts only those duplicates to
evaluated meshes, joins them by material, and exports the temporary copies.
The loaded source datablocks are never saved or changed on disk.
"""
import os

import bpy

ASSET_IDS = tuple(os.environ.get('ASSET_EXPORT_IDS', 'anubias,cryptocoryne,vallisneria,river-stone,slate-stone,driftwood,neon-tetra').split(','))
SOURCE_DIR = os.path.abspath(os.environ['ASSET_SOURCE_DIR'])
RAW_DIR = os.path.abspath(os.environ['ASSET_RAW_DIR'])


def duplicate_export_objects():
    source = [obj for obj in bpy.context.scene.objects if obj.type in {'MESH', 'CURVE'} and not obj.get('exclude_from_export', False)]
    copies = []
    for obj in source:
        copy = obj.copy()
        copy.data = obj.data.copy()
        copy.name = obj.name + '_export_copy'
        bpy.context.collection.objects.link(copy)
        copy.matrix_world = obj.matrix_world.copy()
        copies.append(copy)
    bpy.context.view_layer.update()
    bpy.ops.object.select_all(action='DESELECT')
    for obj in copies:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = copies[0]
    bpy.ops.object.convert(target='MESH')
    groups = {}
    for obj in copies:
        material_name = obj.data.materials[0].name if obj.data.materials else 'untextured'
        groups.setdefault(material_name, []).append(obj)
    joined = []
    for material_name, objects in groups.items():
        bpy.ops.object.select_all(action='DESELECT')
        for obj in objects:
            obj.select_set(True)
        bpy.context.view_layer.objects.active = objects[0]
        if len(objects) > 1:
            bpy.ops.object.join()
        result = bpy.context.object
        result.name = material_name + '_export_mesh'
        joined.append(result)
    return joined


def export_asset(asset_id):
    source_file = os.path.join(SOURCE_DIR, asset_id + '.blend')
    output_file = os.path.join(RAW_DIR, asset_id + '.glb')
    bpy.ops.wm.open_mainfile(filepath=source_file, load_ui=False)
    exported = duplicate_export_objects()
    bpy.ops.object.select_all(action='DESELECT')
    for obj in exported:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = exported[0]
    bpy.ops.export_scene.gltf(
        filepath=output_file, export_format='GLB', use_selection=True,
        export_apply=True, export_yup=True, export_materials='EXPORT',
    )
    print('exported existing source ' + source_file)


os.makedirs(RAW_DIR, exist_ok=True)
for asset_id in ASSET_IDS:
    export_asset(asset_id)
