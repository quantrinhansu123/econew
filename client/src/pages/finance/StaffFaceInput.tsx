import { Camera, Upload, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

export type FaceInput = { files: File[]; consent: boolean; code:string };
export const emptyFace: FaceInput = {files:[],consent:false,code:""};

function Preview({file}:{file:File}) {
  const [url,setUrl]=useState("");
  useEffect(()=>{
    const src=URL.createObjectURL(file);
    setUrl(src);
    return ()=>URL.revokeObjectURL(src);
  },[file]);
  return <img className="h-20 w-20 rounded-lg object-cover" alt="Ảnh đăng ký" src={url || undefined}/>;
}

export function StaffFaceInput({value,onChange,disabled,enrolled,canLink}:{
  value:FaceInput; onChange:(v:FaceInput)=>void;disabled:boolean;enrolled:boolean;canLink:boolean;
}) {
  const [camera,setCamera]=useState(false);
  const [error,setError]=useState("");
  const video=useRef<HTMLVideoElement>(null);
  const {files,consent,code}=value;
  useEffect(()=>{
    if (!camera) return;
    let active=true;
    let stream:MediaStream|undefined;
    async function open() {
      try {
        const media=await navigator.mediaDevices.getUserMedia({video:{facingMode:"user"},audio:false});
        if (!active) {media.getTracks().forEach(t=>t.stop());return;}
        stream=media;
        if(video.current) video.current.srcObject=stream;
      } catch {
        if(active){setCamera(false);setError("Không mở được camera. Hãy kiểm tra quyền hoặc chọn ảnh có sẵn.");}
      }
    }
    void open();
    return ()=>{active=false;stream?.getTracks().forEach(t=>t.stop());};
  },[camera]);
  const add=(items:File[])=>{
    if (files.length+items.length>5 || items.some(f=>!["image/png","image/jpeg"].includes(f.type)||!f.size||f.size>5242880)) {
      setError("Tối đa 5 ảnh JPG hoặc PNG, mỗi ảnh tối đa 5 MB.");return;
    }
    setError("");onChange({...value, files:[...files,...items]});
    if(files.length+items.length===5)setCamera(false);
  };
  function capture(){
    const v=video.current;
    if(!v?.videoWidth)return;
    const canvas=document.createElement("canvas");
    canvas.width=v.videoWidth;canvas.height=v.videoHeight;
    canvas.getContext("2d")?.drawImage(v,0,0);
    canvas.toBlob(blob=>{if(blob)add([new File([blob],"selfie.jpg",{type:"image/jpeg"})]);},"image/jpeg",0.91);
  }
  const button="inline-flex items-center gap-2 rounded-lg border border-border bg-white px-3 py-2 font-semibold hover:bg-muted disabled:opacity-50";
  return <fieldset disabled={disabled} className="col-span-full space-y-3 rounded-lg border border-border bg-slate-50 p-4 text-sm">
    <legend className="px-1 font-bold">Chấm công AI · {enrolled?"Cập nhật khuôn mặt":"Chưa đăng ký khuôn mặt"}</legend>
    <p>Không bắt buộc. Chọn 1–5 ảnh rõ mặt của cùng một người. Lưu ảnh mới sẽ thay mẫu nhận diện cũ.</p>
    {canLink && !files.length && !camera && <label className="block">Nếu đã có hồ sơ chấm công, nhập đúng mã cũ
      <input value={code} maxLength={80} className="ml-2 rounded border p-2" placeholder="Mã chấm công cũ" onChange={e=>onChange({...value,code:e.target.value})}/></label>}
    {!code.trim() && <>
      <label className="flex items-center gap-2"><input type="checkbox" checked={consent} onChange={e=>{onChange({...value,consent:e.target.checked,files:[]});setCamera(false);}}/>Nhân viên đã đồng ý sử dụng khuôn mặt để chấm công.</label>
      {consent && <div className="flex flex-wrap gap-2">
        <button type="button" className={button} disabled={files.length>=5} onClick={()=>setCamera(!camera)}><Camera size={16}/>{camera?"Tắt camera":"Mở camera"}</button>
        <label className={button+" relative cursor-pointer focus-within:ring-2"}><Upload size={16}/>Chọn ảnh ({files.length}/5)
          <input aria-label="Chọn ảnh khuôn mặt" disabled={files.length>=5} className="absolute inset-0 w-full cursor-pointer opacity-0" type="file" multiple accept="image/jpeg,image/png" onChange={e=>{add(Array.from(e.target.files??[]));e.target.value="";}}/></label>
      </div>}
      {camera && <div><video ref={video} muted autoPlay playsInline className="mb-2 max-h-52 rounded-lg"/><button type="button" className={button} onClick={capture}>Chụp ảnh</button></div>}
      {!!files.length && <div className="flex flex-wrap gap-3">{files.map((file,i)=><div className="relative" key={i}>
        <Preview file={file}/><button type="button" aria-label={`Bỏ ảnh ${i+1}`} className="absolute right-0 top-0 rounded-full bg-white p-1" onClick={()=>onChange({...value,files:files.filter((_,j)=>j!==i)})}><X size={14}/></button>
      </div>)}</div>}
    </>}
    {error && <p role="alert" className="text-red-700">{error}</p>}
  </fieldset>;
}
