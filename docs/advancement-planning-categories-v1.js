"use strict";
// Headings from the Scouts BSA Rank Requirements handbook, 2025 printing.
// Scout rank and the final conference/board requirements have no heading.
(function(root){
  const headings=Object.freeze({
    "Tenderfoot":Object.freeze({1:"Camping and Outdoor Ethics",2:"Cooking",3:"Tools",4:"First Aid and Nature",5:"Hiking",6:"Fitness",7:"Citizenship",8:"Leadership",9:"Scout Spirit"}),
    "Second Class":Object.freeze({1:"Camping and Outdoor Ethics",2:"Cooking and Tools",3:"Navigation",4:"Nature",5:"Aquatics",6:"First Aid and Emergency Preparedness",7:"Fitness",8:"Citizenship",9:"Personal Safety Awareness",10:"Scout Spirit"}),
    "First Class":Object.freeze({1:"Camping and Outdoor Ethics",2:"Cooking",3:"Tools",4:"Navigation",5:"Nature",6:"Aquatics",7:"First Aid and Emergency Preparedness",8:"Fitness",9:"Citizenship",10:"Leadership",11:"Scout Spirit"})
  });
  const valid=Object.freeze({
    "Scout":"1a 1b 1c 1d 1e 1f 2a 2b 2c 2d 3a 3b 4a 4b 5 6a 6b 7",
    "Tenderfoot":"1a 1b 1c 2a 2b 2c 3a 3b 3c 3d 4a 4b 4c 4d 5a 5b 5c 5d 6a 6b 6c 7a 7b 8 9 10 11",
    "Second Class":"1a 1b 1c 2a 2b 2c 2d 2e 2f 2g 3a 3b 3c 3d 4 5a 5b 5c 5d 6a 6b 6c 6d 6e 7a 7b 7c 8a 8b 8c 8d 8e 9a 9b 10 11 12",
    "First Class":"1a 1b 2a 2b 2c 2d 2e 3a 3b 3c 3d 4a 4b 5a 5b 5c 5d 6a 6b 6c 6d 6e 7a 7b 7c 7d 7e 7f 8a 8b 9a 9b 9c 9d 10 11 12 13"
  });
  function category(rank,id){
    if(typeof id!=="string"||!Object.hasOwn(valid,rank)||!valid[rank].split(" ").includes(id))return undefined;
    return headings[rank]?.[parseInt(id,10)]??null;
  }
  const api=Object.freeze({category,headings});
  if(typeof module!=="undefined"&&module.exports)module.exports=api;
  if(root)root.BasecampAdvancementCategories=api;
})(typeof window!=="undefined"?window:null);
