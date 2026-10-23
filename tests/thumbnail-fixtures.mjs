// Deterministic visual regressions: narrow peaks, gaps and turning coordinates.
export function thumbnailFixtures() {
  const n=131079,x=Array.from({length:n},(_,i)=>i+1),y=x.map((_,i)=>((i%97)-48)/8);
  y[65535]=71;y[65536]=-53;y[n-2]=92;
  const trace=(name,data,settings={})=>({name,dataset:{id:'d',kind:'trace',fingerprint:'fixture',data},
    view:{id:'v',kind:'line',title:'Trace',series:[{dataset_id:'d'}],x:{direction:'ascending'},y:{},...settings}});
  const gap=y.slice();for(const i of [0,7,8,65535,65536,65537,n-1])gap[i]=null;
  const result=[trace('signed',{x,y}),trace('gaps',{x,y:gap}),
    trace('reversed',{x:x.map(v=>n-v+1),y},{x:{direction:'descending'},y:{direction:'descending',include_zero:true}}),
    trace('returning',{x:x.map((_,i)=>i%131),y}),
    trace('log-sticks',{x,y:y.map(v=>v===0?0:v+54)},{kind:'sticks',x:{scale:'log',direction:'descending'},y:{scale:'log'}}),
    trace('constant',{x:[3,3,3],y:[2,2,2]}),
    trace('signed-sticks',{x:[3,2,1,0],y:[-5,0,8,2]},{kind:'sticks',y:{include_zero:true}})];
  const width=311,height=223,z=Array.from({length:width*height},(_,i)=>(i%71-35)/4);z[65535]=-99;z[65536]=83;
  for(const reversed of [false,true]) result.push({name:reversed?'grid-reversed':'grid',
    dataset:{id:'d',kind:'grid',fingerprint:'fixture',data:{x:Array.from({length:width},(_,i)=>reversed?width-i:i),y:Array.from({length:height},(_,i)=>height-i),z}},
    view:{id:'v',kind:'heatmap',title:'Grid',series:[{dataset_id:'d'}],x:{direction:reversed?'descending':'ascending'},y:{direction:'descending'}}});
  return result;
}
