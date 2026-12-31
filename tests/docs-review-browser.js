// Injected only by the authenticated loopback test server, inside the app bootstrap.
{

 let selected=null;
 window.requestGoogleExport=async(_,endpoint,body,signal)=>{
  if(signal.aborted||!selected||body.unit_id!==mealUnit||body.document_id!=="local_sample_001")throw Object.assign(Error(),{denied:true});
  const file=body.action==="read-navigation-html"?selected.html:selected.pdf;
  if(!file)throw Error("Missing local file");
  return file;
 };
 function review(files,trigger){
  el("review-error").textContent="";
  if(!files.html){el("review-error").textContent="Choose an HTML ZIP first.";return}
  selected=files;trigger.focus();
  const unit=mealUnit,version=generation;
  const opened=googleDestinationViewer.open({id:"local-preview",kind:"google-document",label:"Document review",target:"https://docs.google.com/document/d/local_sample_001/edit"},()=>mealUnit===unit&&generation===version);
  if(!opened)el("review-error").textContent="Wait for the Dashboard to finish loading and try again.";
  document.querySelector(".google-destination-page a.google-destination-original")?.remove();
 }
 el("review-open").onclick=e=>review({html:el("review-zip").files[0],pdf:el("review-pdf").files[0]},e.currentTarget);
 el("review-sample").onclick=e=>review({html:new Blob([Uint8Array.from(atob("UEsDBBQAAAAIAIiynl26H4AMiAAAANwAAAALAAAAU2FtcGxlLmh0bWxFjmEKgzAMha/SG9T9GoxS8ASTbRfoNKzB2EoblN3etDr3I+S9ly8hxl9s5zhFUhMAY/gYLZGJZA2hvc8Qaia6+OeIRFnNyfWMPfywBywIqxpD5Hyy3QEpctnLkWOiy85fsXsTSEtS3r5wAqNFFNPK+oL83QNdkVKDvd6aRoKhmvPH4iul96MbUEsBAhQDFAAAAAgAiLKeXbofgAyIAAAA3AAAAAsAAAAAAAAAAAAAAIABAAAAAFNhbXBsZS5odG1sUEsFBgAAAAABAAEAOQAAALEAAAAAAA=="),x=>x.charCodeAt(0))]),pdf:new Blob([Uint8Array.from(atob("JVBERi0xLjMKJZOMi54gUmVwb3J0TGFiIEdlbmVyYXRlZCBQREYgZG9jdW1lbnQgKG9wZW5zb3VyY2UpCjEgMCBvYmoKPDwKL0YxIDIgMCBSCj4+CmVuZG9iagoyIDAgb2JqCjw8Ci9CYXNlRm9udCAvSGVsdmV0aWNhIC9FbmNvZGluZyAvV2luQW5zaUVuY29kaW5nIC9OYW1lIC9GMSAvU3VidHlwZSAvVHlwZTEgL1R5cGUgL0ZvbnQKPj4KZW5kb2JqCjMgMCBvYmoKPDwKL0NvbnRlbnRzIDcgMCBSIC9NZWRpYUJveCBbIDAgMCA1OTUuMjc1NiA4NDEuODg5OCBdIC9QYXJlbnQgNiAwIFIgL1Jlc291cmNlcyA8PAovRm9udCAxIDAgUiAvUHJvY1NldCBbIC9QREYgL1RleHQgL0ltYWdlQiAvSW1hZ2VDIC9JbWFnZUkgXQo+PiAvUm90YXRlIDAgL1RyYW5zIDw8Cgo+PiAKICAvVHlwZSAvUGFnZQo+PgplbmRvYmoKNCAwIG9iago8PAovUGFnZU1vZGUgL1VzZU5vbmUgL1BhZ2VzIDYgMCBSIC9UeXBlIC9DYXRhbG9nCj4+CmVuZG9iago1IDAgb2JqCjw8Ci9BdXRob3IgKGFub255bW91cykgL0NyZWF0aW9uRGF0ZSAoRDoyMDI2MTIzMDIyMjAxNy0wNScwMCcpIC9DcmVhdG9yIChhbm9ueW1vdXMpIC9LZXl3b3JkcyAoKSAvTW9kRGF0ZSAoRDoyMDI2MTIzMDIyMjAxNy0wNScwMCcpIC9Qcm9kdWNlciAoUmVwb3J0TGFiIFBERiBMaWJyYXJ5IC0gXChvcGVuc291cmNlXCkpIAogIC9TdWJqZWN0ICh1bnNwZWNpZmllZCkgL1RpdGxlICh1bnRpdGxlZCkgL1RyYXBwZWQgL0ZhbHNlCj4+CmVuZG9iago2IDAgb2JqCjw8Ci9Db3VudCAxIC9LaWRzIFsgMyAwIFIgXSAvVHlwZSAvUGFnZXMKPj4KZW5kb2JqCjcgMCBvYmoKPDwKL0ZpbHRlciBbIC9BU0NJSTg1RGVjb2RlIC9GbGF0ZURlY29kZSBdIC9MZW5ndGggMTg5Cj4+CnN0cmVhbQpHYXJvOF8kXCU1JjRIIWNNRS5cbFFqcVM0TytOcis3SkAkUk4+ZTpeViRbInFMKzsxSz1fODEjRGhdRCtkSitYa1g7TE88SkpAa2YuUmFbI0BhLkA4bCZAO0FXXCFrMmx1YTQtI0IqO0FpQShTb15wPixtPilZRUltITk9IyRDdCNEO1o8bEA9JSpFOD5PLE5eNU5qSElgbWN1OF0vOiwrVGg+dFlTM0BPVE5uOm9iXkxnPiohVWYsM1VBfj5lbmRzdHJlYW0KZW5kb2JqCnhyZWYKMCA4CjAwMDAwMDAwMDAgNjU1MzUgZiAKMDAwMDAwMDA2MSAwMDAwMCBuIAowMDAwMDAwMDkyIDAwMDAwIG4gCjAwMDAwMDAxOTkgMDAwMDAgbiAKMDAwMDAwMDQwMiAwMDAwMCBuIAowMDAwMDAwNDcwIDAwMDAwIG4gCjAwMDAwMDA3MzEgMDAwMDAgbiAKMDAwMDAwMDc5MCAwMDAwMCBuIAp0cmFpbGVyCjw8Ci9JRCAKWzw1YTMzOGEwOTY5YjcxYmFkOGM2NzE0M2UzNWZiMzU0MD48NWEzMzhhMDk2OWI3MWJhZDhjNjcxNDNlMzVmYjM1NDA+XQolIFJlcG9ydExhYiBnZW5lcmF0ZWQgUERGIGRvY3VtZW50IC0tIGRpZ2VzdCAob3BlbnNvdXJjZSkKCi9JbmZvIDUgMCBSCi9Sb290IDQgMCBSCi9TaXplIDgKPj4Kc3RhcnR4cmVmCjEwNjkKJSVFT0YK"),x=>x.charCodeAt(0))],{type:"application/pdf"})},e.currentTarget);
 el("review-end").onclick=async()=>{selected=null;googleDestinationViewer.reset();await fetch("/logout",{method:"POST"});location.replace("/")};
 window.addEventListener("pagehide",()=>{selected=null;googleDestinationViewer.reset()});
}
