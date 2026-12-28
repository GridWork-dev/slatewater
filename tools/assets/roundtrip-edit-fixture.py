"""Change only an output fixture blend to prove the exporter reads existing source."""
import os
import bpy

fixture = os.path.abspath(os.environ['ROUNDTRIP_FIXTURE_BLEND'])
bpy.ops.wm.open_mainfile(filepath=fixture, load_ui=False)
leaf = bpy.data.objects.get('anubias_leaf_05')
if leaf is None:
    raise RuntimeError('fixture is missing the expected editable anubias leaf')
leaf.scale.x *= 1.8
leaf.scale.y *= 1.8
bpy.ops.wm.save_as_mainfile(filepath=fixture, check_existing=False)
print('edited fixture only: ' + fixture)
