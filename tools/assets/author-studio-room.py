"""Author the warm botanical workbench room source in factory-startup Blender.

The runtime tank is intentionally absent.  Its top rests at Blender Z=-.012;
the volume X[-.32,.32], Y[-.17,.17], Z>=-.012 is kept completely clear.
"""
import os
import math
import bpy

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../..'))
OUT = os.path.join(ROOT, 'assets-source/blender/environments/studio-room.blend')


def clear():
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete(use_global=False)
    for kind in (bpy.data.meshes, bpy.data.materials, bpy.data.images):
        for item in list(kind): kind.remove(item)


def pixel_image(name, palette, grain='speckle'):
    """Fine, packed hand-painted surface maps without macro checker tiles."""
    size = 128
    image = bpy.data.images.new(name + '_pixel_surface', size, size, alpha=True)
    pixels = []
    for y in range(size):
        for x in range(size):
            if grain == 'wood':
                # Narrow, slightly wandering longitudinal grain.  Four repeats
                # across a slab make the marks read as timber rather than tiles.
                grain_x = (x + int(1 * math.sin(y * .31)) + int(math.sin(y * .08) * 2)) % 31
                selector = 1 if grain_x == 0 else 0
            elif grain == 'plaster':
                # Nearly quiet plaster: rare one- and two-pixel mottling only.
                selector = 1 if (x * 37 + y * 19 + (x // 9) * 11) % 211 == 0 else 0
            else:
                selector = 1 if (x * 17 + y * 29) % 71 == 0 else 0
            pixels.extend(palette[selector])
    image.pixels = pixels; image.update(); image.pack()
    return image


def material(name, palette, grain='speckle', roughness=.7, metallic=0.0, repeat=1.0):
    mat = bpy.data.materials.new(name); mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Roughness'].default_value = roughness
    bsdf.inputs['Metallic'].default_value = metallic
    tex = mat.node_tree.nodes.new('ShaderNodeTexImage')
    tex.image = pixel_image(name, palette, grain); tex.interpolation = 'Closest'; tex.extension = 'REPEAT'
    mapping = mat.node_tree.nodes.new('ShaderNodeMapping')
    mapping.inputs['Scale'].default_value = (repeat, repeat, repeat)
    coords = mat.node_tree.nodes.new('ShaderNodeTexCoord')
    mat.node_tree.links.new(coords.outputs['UV'], mapping.inputs['Vector'])
    mat.node_tree.links.new(mapping.outputs['Vector'], tex.inputs['Vector'])
    mat.node_tree.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    return mat


def cube(name, loc, scale, mat, bevel=.0):
    bpy.ops.mesh.primitive_cube_add(location=loc)
    obj = bpy.context.object; obj.name = name; obj.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(mat)
    if bevel:
        mod = obj.modifiers.new('soft crafted edge', 'BEVEL'); mod.width = bevel; mod.segments = 2
    return obj


def cylinder(name, loc, radius, depth, mat, vertices=12):
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=radius, depth=depth, location=loc)
    obj = bpy.context.object; obj.name = name; obj.data.materials.append(mat)
    bevel = obj.modifiers.new('rim soften', 'BEVEL'); bevel.width = min(.004, radius * .18); bevel.segments = 2
    return obj


def make_room():
    wood = material('warm walnut pixel grain', [(0.18,.065,.022,1), (.192,.072,.025,1), (.205,.080,.029,1)], 'wood', .66, repeat=5.0)
    wood_light = material('honey cut wood', [(.31,.135,.043,1), (.327,.146,.048,1), (.34,.154,.054,1)], 'wood', .62, repeat=5.0)
    plaster = material('warm lime-plaster', [(.41,.31,.22,1), (.435,.335,.24,1)], 'plaster', .88, repeat=1.25)
    green = material('botanical ceramic', [(.055,.18,.12,1), (.10,.30,.18,1)], 'speckle', .55)
    clay = material('terracotta and books', [(.34,.095,.035,1), (.54,.19,.065,1)], 'speckle', .72)
    brass = material('aged brass', [(.28,.17,.035,1), (.55,.38,.08,1)], 'speckle', .34, .65)
    glass = material('window blue', [(.08,.20,.24,1), (.13,.34,.39,1)], 'speckle', .24)

    # Shallow architectural backdrop, behind the tank's reserved Y[-.17,.17].
    cube('studio back wall', (0, .515, .19), (.86, .025, .55), plaster)
    cube('studio floor', (0, .08, -.36), (.88, .78, .025), wood, .012)
    # Offset window: visible atmosphere, never central competition.
    cube('window blue pane', (-.48, .486, .35), (.22, .008, .22), glass)
    for x in (-.70, -.48, -.26): cube('window vertical mullion', (x,.472,.35), (.010,.012,.24), wood_light,.003)
    for z in (.14,.35,.56): cube('window horizontal mullion', (-.48,.472,z), (.23,.012,.009), wood_light,.003)
    cube('window sill', (-.48,.445,.115), (.25,.045,.018), wood_light,.006)

    # Workbench top stops exactly at Z=-.012, allowing the runtime aquarium to sit there.
    cube('thick workbench tabletop', (0, 0, -.044), (.675,.40,.032), wood_light,.012)
    for x in (-.59,.59):
        for y in (-.31,.31): cube('workbench square leg', (x,y,-.205), (.045,.045,.15), wood,.008)
    cube('workbench lower stretcher front', (0,-.32,-.185), (.59,.025,.025), wood,.006)
    cube('workbench lower stretcher rear', (0,.31,-.185), (.59,.025,.025), wood,.006)

    # One compact left station: shelf, pots and tray stay outside x=-.32 clearance.
    cube('left supply shelf upright', (-.60,.31,.16), (.035,.10,.25), wood,.006)
    for z in (.035,.18,.325): cube('left supply shelf', (-.50,.31,z), (.13,.10,.014), wood_light,.005)
    for i, (x,z,r) in enumerate(((-.55,.08,.031),(-.47,.22,.027),(-.42,.37,.024))):
        cylinder('terracotta specimen pot %02d' % i, (x,.255,z), r, .048, clay)
        cylinder('small botanical leaf tuft %02d' % i, (x,.255,z+.043), r*.72, .018, green, 10)
    cube('left tool tray', (-.48,-.275,.008), (.13,.075,.013), green,.005)
    for i, x in enumerate((-.56,-.515,-.47,-.425)):
        cube('tool handle %02d' % i, (x,-.275,.024), (.008,.010,.045), brass,.003)

    # Sparse right-side materials create a lived-in studio without crowding the tank.
    for i, (x, color_mat, h) in enumerate(((.49,clay,.064),(.545,green,.046),(.595,wood_light,.075))):
        cube('reference book %02d' % i, (x,.29,.012+h*.5), (.046,.062,h*.5), color_mat,.003)
    cylinder('small conditioning bottle', (.55,.255,.075), .022, .09, glass, 12)
    cylinder('bottle cap', (.55,.255,.123), .014, .012, brass, 10)
    # Task lamp is pushed behind/right of the reserved tank, with an unlit shade in source.
    cylinder('task lamp base', (.53,.36,.015), .060, .014, brass, 16)
    cube('task lamp upright', (.53,.36,.105), (.012,.012,.09), brass,.004)
    bpy.ops.mesh.primitive_cone_add(vertices=16, radius1=.065, radius2=.040, depth=.075, location=(.49,.31,.205), rotation=(0,.55,0))
    shade=bpy.context.object; shade.name='warm task lamp shade'; shade.data.materials.append(wood_light)


def export_private(path):
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True,
                              export_apply=True, export_yup=True, export_materials='EXPORT')


def main():
    clear(); make_room(); bpy.context.view_layer.update()
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=OUT, check_existing=False)
    private = os.environ.get('STUDIO_ROOM_PRIVATE_GLB')
    if private: export_private(os.path.abspath(private))
    print('authored ' + OUT)


if __name__ == '__main__': main()
