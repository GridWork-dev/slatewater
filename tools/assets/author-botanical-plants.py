"""Author the three hand-composed botanical plant sources.

Run in an isolated factory-startup Blender process.  The colour variation and
veins live in deliberately small packed pixel textures so the leaf silhouettes
stay readable at game distance without modelling tubular vein geometry.
"""
import argparse
import math
import os
import random
import sys
import bpy
from mathutils import Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../..'))
OUT = os.path.join(ROOT, 'assets-source', 'blender')

def clean():
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete(use_global=False)
    for items in (bpy.data.meshes, bpy.data.curves, bpy.data.materials, bpy.data.images):
        for item in list(items):
            items.remove(item)

def pixel_texture(name, palette, seed, bronze=False):
    """A 32px hand-patterned leaf sheet: midrib, irregular side veins, clusters."""
    rng = random.Random(seed)
    size = 32
    image = bpy.data.images.new(name + '_pixels', size, size, alpha=True)
    # glTF base-color textures are sRGB.  Explicitly tag the generated image so
    # Blender exports correct colour metadata instead of treating pixel input as
    # a data map under the browser's colour pipeline.
    image.colorspace_settings.name = 'sRGB'
    px = [0.0] * (size * size * 4)
    dark, base, light, vein = palette
    for y in range(size):
        width = max(2, int(3 + 11 * math.sin(math.pi * (y + .5) / size) ** .62))
        center = 15
        for x in range(center - width, center + width + 1):
            if not 0 <= x < size: continue
            c = base
            dist = abs(x - center)
            # One-pixel midrib and sparse short angled lateral branches. Every
            # pixel mark belongs to a vein rather than a checker-noise pattern.
            if dist == 0: c = vein
            branch_row = 1 + int(max(0, dist - 2) * .42)
            if dist > 2 and abs((y % 7) - branch_row) == 0 and dist < width - 1:
                c = light if dist > width * .72 else vein
            if bronze and y > 10 and (x + y * 2) % 11 == 0: c = (.055, .012, .002, 1)
            px[(y * size + x) * 4:(y * size + x) * 4 + 4] = c
    image.pixels = px
    image.pack()
    return image

def material(name, palette, seed, bronze=False):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    for node in list(nodes): nodes.remove(node)
    out = nodes.new('ShaderNodeOutputMaterial'); bsdf = nodes.new('ShaderNodeBsdfPrincipled')
    tex = nodes.new('ShaderNodeTexImage'); tex.image = pixel_texture(name, palette, seed, bronze)
    tex.interpolation = 'Closest'; tex.extension = 'EXTEND'
    bsdf.inputs['Roughness'].default_value = .82
    links.new(tex.outputs['Color'], bsdf.inputs['Base Color']); links.new(tex.outputs['Alpha'], bsdf.inputs['Alpha'])
    links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])
    return mat

def solid_mat(name, color):
    mat = bpy.data.materials.new(name); mat.diffuse_color = color
    mat.use_nodes = True; mat.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value = color
    mat.node_tree.nodes.get('Principled BSDF').inputs['Roughness'].default_value = .9
    return mat

def folded_leaf(name, base, length, width, yaw, lift, bend, mat, segments=18):
    """Broad, slightly cupped leaf; UVs map to the packed pixel pattern."""
    verts=[]; uvs=[]; faces=[]
    # Nine cross sections give a soft cupped midrib and an organic shoulder
    # without the cost of a blanket subdivision modifier.
    for j in range(segments + 1):
        t=j/segments
        forward=length*t
        arch=lift*t + bend*(math.sin(math.pi*t) ** 1.2)
        for i, across in enumerate((-1, -.75, -.5, -.25, 0, .25, .5, .75, 1)):
            # A rounded shoulder and tighter point avoid the cut-paper ellipse
            # from the first pass.  It still reads as a restrained pixel leaf
            # once the small vein texture is sampled at game distance.
            outline=(.13 + .87*math.sin(math.pi*t)**.61) * (1-.31*max(0,t-.68)/.32)
            x=across*width*outline
            cup=(1-abs(across))*width*.12*math.sin(math.pi*t) + math.sin(t*math.pi*2)*bend*(1-abs(across))
            # tapered petiole base, rounded distal outline and a non-planar fold.
            local=Vector((x, forward, arch+cup))
            rot=Vector((local.x*math.cos(yaw)-local.y*math.sin(yaw), local.x*math.sin(yaw)+local.y*math.cos(yaw), local.z))
            verts.append(Vector(base)+rot); uvs.append(((across+1)*.5, t))
    for j in range(segments):
        for i in range(8):
            a=j*9+i; faces.append((a,a+1,a+10,a+9))
    mesh=bpy.data.meshes.new(name+'_mesh'); mesh.from_pydata(verts, [], faces); mesh.materials.append(mat)
    uv=mesh.uv_layers.new(name='pixel_uv')
    for poly in mesh.polygons:
        for li in poly.loop_indices: uv.data[li].uv=uvs[mesh.loops[li].vertex_index]
    for p in mesh.polygons: p.use_smooth = True
    obj=bpy.data.objects.new(name, mesh); bpy.context.collection.objects.link(obj)
    # A paper-thin volume gives each leaf an authored back face without
    # coplanar reverse polygons. It survives GLB export and reads correctly
    # from both allowed tank viewpoints.
    solidify=obj.modifiers.new('leaf underside','SOLIDIFY'); solidify.thickness=.00022; solidify.offset=0
    return obj

def curve(name, points, radius, mat):
    cu=bpy.data.curves.new(name, 'CURVE'); cu.dimensions='3D'; cu.resolution_u=2
    sp=cu.splines.new('BEZIER'); sp.bezier_points.add(len(points)-1)
    for b, co in zip(sp.bezier_points, points): b.co=co; b.handle_left_type='AUTO'; b.handle_right_type='AUTO'
    cu.bevel_depth=radius; cu.bevel_resolution=1; cu.resolution_u=2
    obj=bpy.data.objects.new(name, cu); bpy.context.collection.objects.link(obj); obj.data.materials.append(mat); return obj

def orb(name, location, scale, mat):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=1, location=location)
    o=bpy.context.object; o.name=name; o.scale=scale; o.data.materials.append(mat); return o

def compact_clump(factor):
    """Apply the gameplay footprint in the editable source, not at runtime."""
    meshes=[o for o in bpy.context.scene.objects if o.type in {'MESH','CURVE'}]
    for obj in meshes:
        obj.scale = tuple(v * factor for v in obj.scale)
        obj.select_set(True)
    bpy.context.view_layer.objects.active=meshes[0]
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)

# Values are authored in linear space; keep them intentionally deep under the
# game renderer's light so the small yellow-green clusters remain accents.
# Linear scene values deliberately lift to a readable deep green after the
# browser's sRGB decode, while the low red channel avoids a fluorescent lawn hue.
LEAF=( (.020,.070,.009,1), (.095,.300,.030,1), (.180,.400,.052,1), (.125,.320,.026,1) )

def anubias():
    clean(); leaf=material('anubias_broad_leaf_pixels', LEAF, 11); stem=solid_mat('anubias_rhizome', (.080,.028,.006,1))
    # horizontal attached rhizome and irregular crown spacing.
    curve('anubias_rhizome', [(-.075,-.005,.012),(-.025,.0,.018),(.028,-.005,.015),(.072,.012,.010)], .008, stem)
    orb('anubias_rhizome_root_left',(-.075,-.005,.012),(.010,.008,.008),stem)
    orb('anubias_rhizome_root_right',(.072,.012,.010),(.009,.008,.007),stem)
    configs=[(-.060,-.005,2.7,.070,.043,.034),(-.037,.008,2.15,.081,.047,.046),(-.014,-.008,1.48,.086,.052,.058),(.013,.004,.83,.081,.048,.047),(.039,-.005,.23,.073,.044,.038),(.062,.009,-.35,.061,.038,.029),(-.002,.008,-1.30,.059,.034,.024),(-.050,.0,-2.05,.052,.031,.020),(-.030,-.010,-.72,.057,.033,.025),(.028,.010,1.92,.061,.035,.028)]
    for i,(x,y,a,l,w,h) in enumerate(configs):
        start=(x,y,.014); tip=(x+math.cos(a)*l*.25,y+math.sin(a)*l*.25,.028+h*.18)
        curve('anubias_petite_stem_%02d'%i,[start,tip],.0022,stem)
        folded_leaf('anubias_leaf_%02d'%i, tip, l,w,a,h,.006+(i%2)*.006,leaf,18)
    compact_clump(.78)

def cryptocoryne():
    clean(); leaf=material('cryptocoryne_crinkled_pixels', LEAF, 37, True); stem=solid_mat('cryptocoryne_crown', (.072,.024,.004,1))
    orb('cryptocoryne_crown',(0,0,.008),(.028,.025,.010),stem)
    configs=[(-2.72,.102,.037,.041),(-2.18,.114,.041,.054),(-1.60,.118,.040,.046),(-1.08,.109,.035,.061),(-.54,.122,.042,.052),(.02,.113,.038,.064),(.61,.105,.037,.047),(1.16,.115,.043,.058),(1.70,.097,.034,.043),(2.28,.089,.033,.036),(2.75,.085,.029,.031),(-.28,.091,.028,.040),(1.42,.087,.027,.038)]
    for i,(a,l,w,h) in enumerate(configs):
        start=(math.cos(a)*.011,math.sin(a)*.011,.010)
        tip=(math.cos(a)*.025,math.sin(a)*.025,.018)
        curve('cryptocoryne_petite_stem_%02d'%i,[start,tip],.0019,stem)
        # alternating positive/negative folds read as a wavy crinkled rosette.
        folded_leaf('cryptocoryne_crinkle_leaf_%02d'%i,tip,l,w,a,h,(-.012 if i%2 else .014),leaf,15)
    compact_clump(.82)

def vallisneria():
    clean(); leaf=material('vallisneria_ribbon_pixels', LEAF, 73); stem=solid_mat('vallisneria_crown', (.035,.100,.008,1))
    orb('vallisneria_crown',(0,0,.007),(.025,.024,.009),stem)
    # each blade is a flat, twisted segmented ribbon: no cylinders, deliberate curls.
    for i in range(13):
        a=i*2.399; length=.158+(i%5)*.012; width=.0065+(i%3)*.001
        verts=[]; faces=[]; uvs=[]; seg=10
        for j in range(seg+1):
            t=j/seg; angle=a + .55*t + math.sin(t*math.pi*1.5+i)*.22
            radius=.012 + length*t*.34
            center=Vector((math.cos(angle)*radius,math.sin(angle)*radius,.008+length*t*.88 + math.sin(t*math.pi*2+i)*.010))
            side=Vector((-math.sin(angle),math.cos(angle),.16*math.cos(t*math.pi+i))).normalized()
            for s in (-1,1): verts.append(center+side*s*width*(1-.35*t)); uvs.append(((s+1)*.5,t))
        for j in range(seg): faces.append((j*2,j*2+1,j*2+3,j*2+2))
        mesh=bpy.data.meshes.new('vallisneria_ribbon_%02d_mesh'%i); mesh.from_pydata(verts,[],faces); mesh.materials.append(leaf)
        uv=mesh.uv_layers.new(name='pixel_uv')
        for poly in mesh.polygons:
            for li in poly.loop_indices: uv.data[li].uv=uvs[mesh.loops[li].vertex_index]
        obj=bpy.data.objects.new('vallisneria_curling_ribbon_%02d'%i,mesh); bpy.context.collection.objects.link(obj)

BUILD={'anubias':anubias,'cryptocoryne':cryptocoryne,'vallisneria':vallisneria}
parser=argparse.ArgumentParser(); parser.add_argument('asset',choices=tuple(BUILD)+('all',))
args=parser.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [])
ids=tuple(BUILD) if args.asset=='all' else (args.asset,)
for asset in ids:
    BUILD[asset](); bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, asset+'.blend'))
    print('saved',asset)
