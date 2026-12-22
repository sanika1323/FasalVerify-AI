import sys, glob, numpy as np
sys.path.insert(0,'/home/claude/fv/backend')
from app.geo.raster import Raster
D='/mnt/user-data/uploads/FasalVerify-AI/Data/Amravati'
S2=glob.glob(D+'/*SENTINEL-2*/*/2026_11_26')[0]; S1=glob.glob(D+'/*SENTINEL-1*/*/2026_12_01')[0]
def rd(path):
    with Raster(path) as r:
        return r.read(0,r.info.height,0,r.info.width), r.info
def load():
    bands={}
    for b in ['B01','B02','B03','B04','B05','B06','B07','B08','B8A','B09','B11','B12']:
        a,info=rd(f'{S2}/{b}.tif'); bands[b]=a[0].astype('float32')*1e-4
    scl,_=rd(f'{S2}/SCL.tif'); tci,_=rd(f'{S2}/TCI.tif')
    vv,_=rd(f'{S1}/vv.tif'); vh,_=rd(f'{S1}/vh.tif')
    return bands, scl[0], tci, vv[0], vh[0], info
