"""Author the editable botanical-pixel neon tetra source.

Run only in a factory-startup Blender process.  The source keeps the opaque fish
in one shared vertex-colour material and all fins in one translucent material;
the normal exporter consequently produces two runtime primitives.
"""
import math
import os

import bpy
from mathutils import Vector


ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "../.."))
OUT = os.path.join(ROOT, "assets-source", "blender", "neon-tetra.blend")

# Deliberately small palette: faceted shading reads as hand-authored pixels at
# game distance without needing a second marking material or external texture.
SILVER = (0.105, 0.19, 0.22, 1.0)
SILVER_LIGHT = (0.16, 0.29, 0.31, 1.0)
SILVER_DARK = (0.050, 0.105, 0.12, 1.0)
BLUE = (0.002, 0.075, 0.70, 1.0)
BLUE_LIGHT = (0.025, 0.38, 0.95, 1.0)
BLUE_DARK = (0.001, 0.022, 0.32, 1.0)
RED = (0.76, 0.012, 0.006, 1.0)
RED_LIGHT = (1.0, 0.075, 0.025, 1.0)
EYE_BLACK = (0.004, 0.008, 0.012, 1.0)
EYE_GOLD = (0.80, 0.94, 0.30, 1.0)
FIN = (0.11, 0.31, 0.45, 0.58)


def clear():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for collection in (bpy.data.meshes, bpy.data.materials, bpy.data.images):
        for item in list(collection):
            collection.remove(item)


def vertex_material():
    material = bpy.data.materials.new("tetra_opaque_pixel_marks")
    material.use_nodes = True
    nodes = material.node_tree.nodes
    links = material.node_tree.links
    bsdf = nodes.get("Principled BSDF")
    bsdf.inputs["Roughness"].default_value = 0.44
    color = nodes.new("ShaderNodeVertexColor")
    color.layer_name = "pixel_color"
    links.new(color.outputs["Color"], bsdf.inputs["Base Color"])
    return material


def fin_material():
    material = bpy.data.materials.new("tetra_translucent_fins")
    material.use_nodes = True
    bsdf = material.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = FIN
    bsdf.inputs["Roughness"].default_value = 0.34
    bsdf.inputs["Alpha"].default_value = FIN[3]
    if hasattr(material, "surface_render_method"):
        material.surface_render_method = "DITHERED"
    return material


def color_layer(mesh, colors):
    layer = mesh.color_attributes.new("pixel_color", "FLOAT_COLOR", "CORNER")
    for poly in mesh.polygons:
        color = colors[poly.index]
        for index in poly.loop_indices:
            layer.data[index].color = color


def body_color(x, z, y, poly_index):
    # Stripes follow the raised upper lateral line. Red begins clearly behind
    # mid-body (negative X is tailward in this +X-forward source).
    # Tight, low-contrast clusters emulate scale pixels without turning each
    # broad face into a checkerboard panel.
    return (SILVER_LIGHT if poly_index % 31 == 0 else
            SILVER_DARK if poly_index % 37 == 0 else SILVER)


def make_body(material):
    rings = 34
    around = 16
    verts = []
    # +X is the eye/nose end; tail deformation operates safely on the negative-X
    # tapered section. Total body length is 3.4 cm before the thin tail fin.
    profile = [
        (-0.0114, .00075, .00100), (-0.0102, .00155, .00210),
        (-0.0075, .00230, .00310), (-0.0035, .00265, .00365),
        (0.0025, .00265, .00375), (0.0075, .00248, .00358),
        (0.0115, .00218, .00320), (0.0145, .00172, .00265),
        (0.0162, .00105, .00172), (0.0170, .00034, .00055),
    ]
    # Interpolate the hand-defined anatomical profile into a low-poly body.
    for ring in range(rings):
        t = ring / (rings - 1)
        pos = t * (len(profile) - 1)
        i = min(int(pos), len(profile) - 2)
        f = pos - i
        a, b = profile[i], profile[i + 1]
        x, ry, rz = [a[n] * (1 - f) + b[n] * f for n in range(3)]
        # The previous capsule read too stocky at actual tank distance. A
        # slightly shallower body leaves the stable length and swimming pivot
        # untouched while making the stripes and fin silhouette do more work.
        ry *= .86
        rz *= .86
        for segment in range(around):
            theta = 2 * math.pi * segment / around
            # A modestly flattened belly makes a recognizable tetra, not a capsule.
            z = math.sin(theta) * rz - 0.00032 * max(0.0, -math.sin(theta))
            verts.append((x, math.cos(theta) * ry, z))
    faces = []
    for ring in range(rings - 1):
        for segment in range(around):
            nxt = (segment + 1) % around
            faces.append((ring * around + segment, (ring + 1) * around + segment,
                          (ring + 1) * around + nxt, ring * around + nxt))
    mesh = bpy.data.meshes.new("neon_tetra_anatomical_body_mesh")
    mesh.from_pydata(verts, [], faces)
    mesh.materials.append(material)
    colors = []
    for face in mesh.polygons:
        point = sum((Vector(mesh.vertices[i].co) for i in face.vertices), Vector()) / len(face.vertices)
        colors.append(body_color(point.x, point.z, point.y, face.index))
        face.use_smooth = True
    color_layer(mesh, colors)
    obj = bpy.data.objects.new("neon_tetra_body_plus_x_forward", mesh)
    bpy.context.collection.objects.link(obj)
    return obj


def side_band(name, side, samples, color, material):
    """Make a continuous lateral marking with vertex color, no added material."""
    verts = []
    for x, half_y, low, high in samples:
        y = side * (half_y + .00010)
        verts.extend(((x, y, low), (x, y, high)))
    faces = []
    for index in range(len(samples) - 1):
        a = index * 2
        faces.append((a, a + 2, a + 3, a + 1) if side < 0 else (a, a + 1, a + 3, a + 2))
    mesh = bpy.data.meshes.new(name + "_mesh")
    mesh.from_pydata(verts, [], faces)
    mesh.materials.append(material)
    color_layer(mesh, [color for face in mesh.polygons])
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return obj


def make_markings(material):
    # The painted fields sit just above the flanks so each reads as a single
    # biological stripe instead of a chance arrangement of body facets.
    blue = [(-.0105,.00158,.00056,.00151), (-.006,.00215,.00071,.00181),
            (.000,.00243,.00076,.00187), (.007,.00225,.00067,.00172),
            (.0125,.00161,.00051,.00135)]
    red = [(-.0107,.00148,-.00148,-.00081), (-.007,.00214,-.00162,-.00080),
           (-.003,.00234,-.00151,-.00073), (-.0014,.00232,-.00132,-.00077)]
    for side in (-1, 1):
        side_band("neon_tetra_cyan_continuous_%s" % side, side, blue, BLUE, material)
        side_band("neon_tetra_red_rear_continuous_%s" % side, side, red, RED, material)


def make_eye(name, side, material):
    # A gold rim and inset dark pupil stay legible at normal play distance.
    position = (0.0134, side * 0.00214, 0.00132)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=6, location=position)
    obj = bpy.context.object
    obj.name = name
    obj.scale = (0.00093, 0.00023, 0.00093)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(material)
    colors = [EYE_GOLD for p in obj.data.polygons]
    color_layer(obj.data, colors)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=8, ring_count=5, location=(position[0], position[1] + side * .00020, position[2]))
    pupil = bpy.context.object
    pupil.name = name + "_dark_pupil"
    pupil.scale = (.00053, .00014, .00053)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    pupil.data.materials.append(material)
    color_layer(pupil.data, [EYE_BLACK for p in pupil.data.polygons])
    return obj


def fin(name, vertices, material):
    mesh = bpy.data.meshes.new(name + "_mesh")
    mesh.from_pydata(vertices, [], [(0, index, index + 1) for index in range(1, len(vertices) - 1)])
    mesh.materials.append(material)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return obj


def make_fins(material):
    # Fins are simple, gently offset membranes. Their separate material exports
    # as a single translucent primitive, while source objects stay editable.
    # A seven-point fork leaves shallow notches between three visible tail rays.
    fin("neon_tetra_tail_forked", [(-.0106, 0, .00115), (-.0168, 0, .00335),
                                   (-.0148, 0, .00105), (-.0170, 0, 0),
                                   (-.0148, 0, -.00105), (-.0168, 0, -.00365),
                                   (-.0106, 0, -.00135)], material)
    fin("neon_tetra_dorsal", [(-.004, 0, .00245), (-.001, 0, .00555), (.003, 0, .00492),
                              (.007, 0, .00265)], material)
    fin("neon_tetra_anal", [(-.005, 0, -.0024), (-.001, 0, -.00445), (.004, 0, -.0042),
                             (.008, 0, -.00245)], material)
    fin("neon_tetra_pectoral_left", [(.010, .0021, .0001), (.007, .0045, -.0022),
                                      (.004, .00235, -.0014), (.007, .00215, .00055)], material)
    fin("neon_tetra_pectoral_right", [(.010, -.0021, .0001), (.007, -.0045, -.0022),
                                       (.004, -.00235, -.0014), (.007, -.00215, .00055)], material)


def main():
    clear()
    opaque = vertex_material()
    fins = fin_material()
    make_body(opaque)
    make_markings(opaque)
    make_eye("neon_tetra_eye_left", 1, opaque)
    make_eye("neon_tetra_eye_right", -1, opaque)
    make_fins(fins)
    bpy.context.view_layer.update()
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=OUT, check_existing=False)
    print("authored " + OUT)


if __name__ == "__main__":
    main()
