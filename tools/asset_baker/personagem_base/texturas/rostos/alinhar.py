import mediapipe as mp, numpy as np, json
from PIL import Image, ImageDraw, ImageFilter
from mediapipe.tasks import python as mpp
from mediapipe.tasks.python import vision
d=vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(base_options=mpp.BaseOptions(model_asset_path='fl.task'),num_faces=1))
OV=[10,338,297,332,284,251,389,356,454,323,361,288,397,365,379,378,400,377,152,148,176,149,150,136,172,58,132,93,234,127,162,21,54,103,67,109]
N=474; T=np.array([[148,158],[325,158],[240,335]],np.float64)
sheets=[('30d432e6',2,2),('02d84f01',3,4),('131eb36b',5,4)]
def affine(S,T):
    A=np.hstack([S,np.ones((3,1))]); M=np.linalg.solve(A,T); return M  # 3x2, src->dst
def fill(img,m):
    a=np.asarray(img,np.float32); m=m.astype(np.float32)
    out=a.copy(); done=m>0.98
    res=np.zeros_like(a); have=np.zeros(m.shape,bool)
    for s in [3,8,18,40,90,200]:
        num=np.stack([np.asarray(Image.fromarray((a[...,c]*m).astype(np.uint8)).filter(ImageFilter.GaussianBlur(s)),np.float32) for c in range(3)],-1)
        den=np.asarray(Image.fromarray((m*255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(s)),np.float32)/255
        ok=(den>0.12)&~have; res[ok]=(num/np.maximum(den,1e-3)[...,None])[ok]*(1.0); have|=ok
    mm=m[...,None]; return res*(1-mm)+a*mm
k=0;tiles=[]
for name,cols,rows in sheets:
    im=Image.open(f'up/{name}.jpg').convert('RGB');W,H=im.size
    for r in range(rows):
        for c in range(cols):
            x0,x1=round(c*W/cols),round((c+1)*W/cols);y0,y1=round(r*H/rows),round((r+1)*H/rows)
            cell=im.crop((x0+3,y0+3,x1-3,y1-3));cw,ch=cell.size
            L=d.detect(mp.Image(image_format=mp.ImageFormat.SRGB,data=np.ascontiguousarray(np.asarray(cell)))).face_landmarks[0]
            P=lambda i:np.array([L[i].x*cw,L[i].y*ch])
            S=np.array([P(468),P(473),(P(13)+P(14))/2])
            M=affine(S,T)  # src->dst; PIL wants dst->src coeffs
            inv=np.linalg.inv(np.vstack([M.T,[0,0,1]]))  # dst->src (3x3), using column form
            coeffs=(inv[0,0],inv[0,1],inv[0,2],inv[1,0],inv[1,1],inv[1,2])
            warped=cell.transform((N,N),Image.AFFINE,coeffs,Image.BICUBIC)
            poly=[tuple(M.T[:, :2]@P(i)+M.T[:,2]) for i in OV]
            val=Image.new('L',cell.size,255).transform((N,N),Image.AFFINE,coeffs,Image.BILINEAR).filter(ImageFilter.MinFilter(15))
            mk=Image.new('L',(N,N),0);ImageDraw.Draw(mk).polygon(poly,fill=255)
            mk=mk.filter(ImageFilter.MinFilter(9));mk=Image.fromarray(np.minimum(np.asarray(mk),np.asarray(val))).filter(ImageFilter.GaussianBlur(6))
            res=fill(warped,np.asarray(mk,np.float32)/255)
            o=Image.fromarray(np.clip(res,0,255).astype(np.uint8)); o.save(f'faces/al_{k:02d}.png'); tiles.append(o); k+=1
W2=237;sheet=Image.new('RGB',(W2*9,W2*4))
for i,t in enumerate(tiles): sheet.paste(t.resize((W2,W2),Image.LANCZOS),((i%9)*W2,(i//9)*W2))
sheet.save('aligned_sheet.png')
