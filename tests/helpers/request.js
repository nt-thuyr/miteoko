import {Readable} from 'node:stream';

// Exercise the HTTP request handler without binding a port (works in restricted CI).
export function request(server,path,method='GET',body,raw) {
  return new Promise((resolve,reject)=>{
    const req=Readable.from([raw??(body===undefined?'':JSON.stringify(body))]);
    Object.assign(req,{url:path,method,headers:{host:'localhost','content-type':'application/json'}});
    let status=200;
    const res={
      writeHead(code){status=code;},
      end(data){resolve(new Response(data,{status}));}
    };
    Promise.resolve(server.listeners('request')[0](req,res)).catch(reject);
  });
}
