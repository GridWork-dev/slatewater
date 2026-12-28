"""Author the three editable botanical-pixel hardscape sources.

Run only in a factory-startup Blender process.  This intentionally does not
participate in the shipping exporter: it makes the owned .blend sources, whose
packed pixel textures and named branch/strata meshes stay editable.
"""
import math
import os
import random
import bpy
from mathutils import Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../..'))
OUT = os.path.join(ROOT, 'assets-source', 'blender')

def clear():
    bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete(use_global=False)
    for group in (bpy.data.meshes, bpy.data.curves, bpy.data.materials, bpy.data.images):
        for item in list(group): group.remove(item)

def pixels(name, palette, kind='mottle'):
    n=32; image=bpy.data.images.new(name+'_pixels', n, n, alpha=True); data=[]
    for y in range(n):
        for x in range(n):
            if kind == 'bark':
                v=(x//3 + int(math.sin(y*.62)*2) + y//8) % 11
                index=0 if v < 2 else (2 if v in (5,6) else 1)
            elif kind == 'slate':
                v=(y + int(math.sin(x*.55)*2) + x//9) % 13
                index=2 if v < 2 else (0 if v in (5,6) else 1)
            else:
                v=(x*3+y*5+x//5) % 13; index=2 if v==0 else (0 if v<4 else 1)
            data.extend(palette[index])
    image.pixels=data; image.update(); image.pack(); return image

def material(name, palette, kind):
    m=bpy.data.materials.new(name); m.use_nodes=True
    p=m.node_tree.nodes.get('Principled BSDF'); p.inputs['Base Color'].default_value=palette[1]; p.inputs['Roughness'].default_value=.84
    # This is the shipping texture path: a packed nearest-neighbor image is
    # directly connected to Base Color, so Blender's GLB exporter emits it.
    tex=m.node_tree.nodes.new('ShaderNodeTexImage'); tex.image=pixels(name,palette,kind); tex.interpolation='Closest'; tex.extension='REPEAT'
    m.node_tree.links.new(tex.outputs['Color'],p.inputs['Base Color'])
    return m

def flat(name,color):
    m=bpy.data.materials.new(name); m.use_nodes=True; p=m.node_tree.nodes.get('Principled BSDF'); p.inputs['Base Color'].default_value=color; p.inputs['Roughness'].default_value=.86; return m

def smooth(obj):
    if obj.type=='MESH':
        for f in obj.data.polygons: f.use_smooth=True

def stone(name, loc, scale, mat, seed, flatten=0.0, rot=(0,0,0)):
    random.seed(seed); bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=4, radius=1, location=loc, rotation=rot)
    o=bpy.context.object; o.name=name
    for v in o.data.vertices:
        d=v.co.normalized(); band=1+.075*math.sin(d.x*7+d.z*4)+.045*math.cos(d.y*11-d.x*3)
        # River stone remains rounded while carrying lopsided, worn history.
        band += .07*max(0,d.x)*max(0,d.z) - .04*max(0,-d.y)
        v.co *= band
    o.scale=scale; bpy.ops.object.transform_apply(location=False,rotation=False,scale=True); o.data.materials.append(mat); smooth(o)
    bevel=o.modifiers.new('soft weathered edge','BEVEL'); bevel.width=.001; bevel.segments=2
    return o

def slate_plate(name, loc, rx, ry, thickness, mat, seed, rot):
    """An irregular, shallow slab with clean broken perimeter and bevels."""
    random.seed(seed); n=11; verts=[]
    radii=[]
    for i in range(n): radii.append(.79 + random.random()*.24)
    for z, jitter in ((-thickness*.5, .45),(thickness*.5, 1.0)):
        for i in range(n):
            a=2*math.pi*i/n; r=radii[i]*(1+random.uniform(-.045,.045)*jitter)
            verts.append((math.cos(a)*rx*r, math.sin(a)*ry*r, z + (random.random()-.5)*thickness*.14))
    faces=[tuple(range(n-1,-1,-1)),tuple(range(n,2*n))]
    for i in range(n): faces.append((i,(i+1)%n,(i+1)%n+n,i+n))
    mesh=bpy.data.meshes.new(name); mesh.from_pydata(verts,[],faces); mesh.materials.append(mat)
    uv=mesh.uv_layers.new(name='UVMap')
    for poly in mesh.polygons:
        for li in poly.loop_indices:
            v=mesh.vertices[mesh.loops[li].vertex_index].co; uv.data[li].uv=(v.x/(rx*2)+.5,v.y/(ry*2)+.5)
    o=bpy.data.objects.new(name,mesh); bpy.context.collection.objects.link(o); o.location=loc; o.rotation_euler=rot
    bevel=o.modifiers.new('chipped bedding edge','BEVEL'); bevel.width=.0022; bevel.segments=2
    for p in mesh.polygons: p.use_smooth=False
    return o

def curve(name, points, radii, mat, resolution=3):
    cu=bpy.data.curves.new(name,'CURVE'); cu.dimensions='3D'; cu.resolution_u=resolution; cu.bevel_depth=1; cu.bevel_resolution=2; cu.resolution_u=2
    sp=cu.splines.new('BEZIER'); sp.bezier_points.add(len(points)-1)
    for p, co, r in zip(sp.bezier_points,points,radii):
        p.co=co; p.radius=r; p.handle_left_type='AUTO'; p.handle_right_type='AUTO'
    ob=bpy.data.objects.new(name,cu); bpy.context.collection.objects.link(ob); cu.materials.append(mat); return ob

def ridge(name, points, width, mat):
    verts=[]; faces=[]
    for i,p in enumerate(points):
        a=Vector(points[max(0,i-1)]); b=Vector(points[min(len(points)-1,i+1)]); t=(b-a).normalized(); side=Vector((-t.y,t.x,0)).normalized()*width
        q=Vector(p); verts += [q-side,q+side]
    for i in range(len(points)-1): faces.append((i*2,i*2+1,i*2+3,i*2+2))
    mesh=bpy.data.meshes.new(name); mesh.from_pydata(verts,[],faces); mesh.materials.append(mat)
    uv=mesh.uv_layers.new(name='UVMap')
    for poly in mesh.polygons:
        for i in poly.loop_indices:
            v=mesh.loops[i].vertex_index; uv.data[i].uv=((v%2),(v//2)/(len(points)-1))
    ob=bpy.data.objects.new(name,mesh); bpy.context.collection.objects.link(ob); sol=ob.modifiers.new('raised bark pixel band','SOLIDIFY'); sol.thickness=.00055
    return ob

def build_river():
    river=material('river_stone_wet_mottle',[(.105,.145,.14,1),(.24,.30,.265,1),(.43,.49,.41,1)],'mottle')
    light=flat('river_stone_healed_chip',(.48,.55,.46,1))
    crevice=flat('river_stone_dark_waterline',(.055,.074,.070,1))
    main=stone('river_stone_irregular_worn_body',(0,0,.038),(.072,.052,.038),river,14,rot=(.11,-.18,.26))
    # A few shallow, embedded healed planes define flow-worn character without spheres-on-spheres.
    for i,(loc,sc,rot) in enumerate([((-.029,-.037,.043),(.026,.012,.009),(.2,.4,.5)),((.036,.022,.053),(.023,.016,.008),(-.1,.2,-.3)),((-.006,.042,.031),(.025,.010,.007),(.5,-.2,.1))]):
        stone('river_stone_healed_plane_%02d'%i,loc,sc,light,30+i,rot=rot)
    # Broken curved mineral seams follow the worn volume instead of a noisy tile.
    seam_a=[(-.050,-.035,.051),(-.018,-.051,.066),(.018,-.048,.062),(.046,-.031,.051)]
    ridge('river_stone_mineral_seam_a',seam_a,.0023,crevice); curve('river_stone_mineral_seam_a_volume',seam_a,[.0017]*4,crevice)
    ridge('river_stone_mineral_glint_a',[(-.044,-.037,.054),(-.018,-.053,.069),(.006,-.051,.067)],.00115,light)
    seam_b=[(-.031,.033,.058),(-.006,.048,.070),(.021,.041,.071),(.047,.022,.060)]
    ridge('river_stone_mineral_seam_b',seam_b,.00175,crevice); curve('river_stone_mineral_seam_b_volume',seam_b,[.0013]*4,crevice)
    main.name='river_stone_contact_body'

def build_slate():
    slate=material('slate_stone_striated_surface',[(.065,.086,.095,1),(.17,.21,.215,1),(.43,.47,.43,1)],'slate')
    edge=flat('slate_stone_pale_bedding_edges',(.50,.53,.48,1))
    fissure=flat('slate_stone_ink_fissures',(.028,.037,.042,1))
    layers=[((0,0,.010),(.084,.052,.010),(.08,-.14,.20)),((-.009,.004,.025),(.075,.048,.011),(-.04,.17,.13)),((.006,-.003,.042),(.063,.040,.010),(.10,-.10,.28)),((-.003,.002,.059),(.049,.031,.008),(-.10,.22,.10))]
    for i,(loc,sc,rot) in enumerate(layers):
        slate_plate('slate_stone_angular_plate_%02d'%i,loc,sc[0],sc[1],sc[2]*2,slate,70+i,rot)
        # pale fracture/bedding lines lie proud of each stepped plate, broken rather than uniform.
        z=loc[2]+sc[2]*.94
        ridge('slate_bedding_line_%02d'%i,[(loc[0]-sc[0]*.72,loc[1]-sc[1]*.10,z),(loc[0]-sc[0]*.18,loc[1]+sc[1]*.13,z+.0008),(loc[0]+sc[0]*.31,loc[1]+sc[1]*.04,z+.0003),(loc[0]+sc[0]*.75,loc[1]-.08*sc[1],z)],.00135,edge)
        fracture=[(loc[0]-sc[0]*.52,loc[1]+sc[1]*.28,z+.00025),(loc[0]-sc[0]*.08,loc[1]+sc[1]*.34,z+.00055),(loc[0]+sc[0]*.28,loc[1]+sc[1]*.18,z)]
        ridge('slate_dark_fracture_%02d'%i,fracture,.00215,fissure); curve('slate_dark_fracture_volume_%02d'%i,fracture,[.00155]*3,fissure)

def build_wood():
    wood=material('driftwood_walnut_pixel_bark',[(.12,.042,.012,1),(.31,.12,.030,1),(.57,.29,.09,1)],'bark')
    dark=flat('driftwood_bark_shadow',(.075,.022,.006,1))
    light=flat('driftwood_bark_ochre_planes',(.63,.32,.105,1))
    # Both ground feet lead to a high arch, leaving a generous unobstructed swim-through opening.
    trunk=[(-.135,-.012,.004),(-.105,-.004,.023),(-.065,.003,.067),(-.012,.007,.091),(.040,.004,.082),(.087,-.004,.049),(.132,-.012,.005)]
    curve('driftwood_tapered_arch_trunk',trunk,[.012,.014,.013,.012,.011,.010,.006],wood)
    ridge('driftwood_bark_ridge_a',[(x,y-.012,z+.007) for x,y,z in trunk[1:-1]],.0023,dark)
    ridge('driftwood_bark_ridge_b',[(x,y+.011,z+.003) for x,y,z in trunk[1:-2]],.00155,dark)
    # Deliberate bark pixel groups: staggered longitudinal crevices and small
    # warm planes, positioned as growth grain rather than a checker overlay.
    for i,(a,b) in enumerate(((0,2),(1,3),(2,4),(3,5))):
        p=trunk[a]; q=trunk[b]
        off=.009 if i%2 else -.010
        crease=[(p[0],p[1]+off,p[2]+.004),(q[0],q[1]+off,q[2]+.004)]
        ridge('driftwood_long_crevice_%02d'%i,crease,.0015,dark); curve('driftwood_long_crevice_volume_%02d'%i,crease,[.0011,.0011],dark)
        if i<3:
            mid=((p[0]*.42+q[0]*.58),(p[1]+off*.55),(p[2]*.42+q[2]*.58+.007))
            ridge('driftwood_warm_bark_plane_%02d'%i,[mid,(mid[0]+.014,mid[1],mid[2]+.006)],.00145,light)
    branches=[
      [(-.073,.001,.058),(-.095,.020,.092),(-.116,.027,.128),(-.104,.031,.151)],
      [(-.032,.006,.080),(-.018,.028,.115),(.009,.042,.143),(.039,.050,.157)],
      [(.026,.005,.084),(.057,-.018,.118),(.083,-.032,.139),(.111,-.039,.146)],
      [(.072,-.001,.061),(.109,.017,.079),(.140,.027,.103),(.157,.031,.106)],
      [(.099,-.006,.038),(.129,-.025,.057),(.156,-.032,.073)] ]
    for i,pts in enumerate(branches):
        # Each terminal ends at a fine growth tip; the shared root stays broad
        # enough to visually melt into the arch instead of looking socketed on.
        curve('driftwood_tapered_branch_%02d'%i,pts,[.0085,.0064,.0038,.00045] if len(pts)==4 else [.008,.0048,.0004],wood)
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=1, location=pts[0])
        join=bpy.context.object; join.name='driftwood_branch_join_%02d'%i
        join.scale=(.0080,.0070,.0070); bpy.ops.object.transform_apply(location=False,rotation=False,scale=True); join.data.materials.append(wood); smooth(join)
        barkline=[(x,y-.003,z+.002) for x,y,z in pts[:-1]]
        ridge('driftwood_branch_bark_%02d'%i,barkline,.0009,dark); curve('driftwood_branch_bark_volume_%02d'%i,barkline,[.00072]*len(barkline),dark)
        if i < 4:
            p,q=pts[0],pts[1]
            ridge('driftwood_branch_glint_%02d'%i,[(p[0],p[1]+.004,p[2]+.002),(q[0],q[1]+.004,q[2]+.002)],.00085,light)
    # forked tips keep an authored branching silhouette, no blunt sticks.
    for i,p in enumerate([branches[0][-2],branches[1][-2],branches[2][-2],branches[3][-2]]):
        x,y,z=p; curve('driftwood_fork_%02d'%i,[(x,y,z),(x-.010,y+.008,z+.018)], [.003,.00035],wood)
        curve('driftwood_fork_%02d_b'%i,[(x,y,z),(x+.012,y-.006,z+.013)], [.0027,.0003],wood)
    for i,a in enumerate((-.9,-.2,.45,1.1)):
        curve('driftwood_root_flare_%02d'%i,[(-.124,-.010,.012),(-.142+math.cos(a)*.018,-.010+math.sin(a)*.017,.003)], [.006,.0025],wood)
    # Two compact knots give the broad trunk a readable, hand-authored history.
    for i,(x,y,z) in enumerate(((-.046,-.011,.063),(.052,.010,.073))):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, location=(x,y,z), scale=(.0052,.0025,.0041))
        knot=bpy.context.object; knot.name='driftwood_knot_crevice_%02d'%i; knot.data.materials.append(dark); smooth(knot)

def make(asset):
    clear()
    if asset=='river-stone': build_river()
    elif asset=='slate-stone': build_slate()
    elif asset=='driftwood': build_wood()
    else: raise ValueError(asset)
    # Curves become explicit meshes so each branch has a stable longitudinal UV
    # map for the direct packed bark texture in the GLB.
    bpy.ops.object.select_all(action='DESELECT')
    curves=[o for o in bpy.context.scene.objects if o.type=='CURVE']
    for o in curves: o.select_set(True)
    if curves:
        bpy.context.view_layer.objects.active=curves[0]; bpy.ops.object.convert(target='MESH')
        for o in bpy.context.selected_objects:
            if not o.data.uv_layers: o.data.uv_layers.new(name='UVMap')
    # Sources are Z-up.  Evaluate curve bevels too, then lift every visual
    # object together so the final exported hardscape has a true contact base.
    deps=bpy.context.evaluated_depsgraph_get(); low=min((o.matrix_world @ v.co).z for o in bpy.context.scene.objects if o.type in {'MESH','CURVE'} for v in o.evaluated_get(deps).to_mesh().vertices)
    for o in bpy.context.scene.objects:
        if o.type in {'MESH','CURVE'}: o.location.z -= low
    os.makedirs(OUT,exist_ok=True); bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT,asset+'.blend'),check_existing=False)
    print('saved',asset)

if __name__=='__main__':
    asset=os.environ.get('HARDSCAPE_ASSET')
    if not asset: raise RuntimeError('set HARDSCAPE_ASSET')
    make(asset)
