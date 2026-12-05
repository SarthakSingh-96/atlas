/* Locally drawn superhero emblems. Shared team emblems intentionally represent team members. */
(() => {
  const symbols = {
    spider:'<ellipse cx="32" cy="32" rx="5" ry="10"/><circle cx="32" cy="21" r="4"/><g fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M28 26 18 19 17 9M36 26 46 19 47 9M27 31 13 26 8 15M37 31 51 26 56 15M27 35 15 38 9 49M37 35 49 38 55 49M29 39 23 48 24 57M35 39 41 48 40 57"/></g>',
    mask:'<path d="M14 12 22 7H42L50 12 46 46 38 56H26L18 46ZM18 25 27 29V34L19 32ZM46 25 37 29V34L45 32ZM25 44H39V48H25Z" fill-rule="evenodd"/>',
    shield:'<circle cx="32" cy="32" r="24" fill="none" stroke="currentColor" stroke-width="4"/><circle cx="32" cy="32" r="17" fill="none" stroke="currentColor" stroke-width="4"/><path d="m32 20 3 9 10 0-8 6 3 10-8-6-8 6 3-10-8-6h10Z"/>',
    hammer:'<path d="m15 10 34 5-2 18-34-5ZM27 32l10 2-3 22-10-2Z"/><path d="M40 14 54 7M43 20l14-4" fill="none" stroke="currentColor" stroke-width="2"/>',
    fist:'<path d="M15 29V16q0-7 7-5l2 1q3-8 10-3 8-5 12 4 8-1 8 7v18L44 54H22L11 37q-3-8 4-8Zm9-15v17m11-17v17m10-14v15" stroke="currentColor" stroke-width="3" fill="none" stroke-linejoin="round"/>',
    panther:'<path d="m12 11 13 9h14l13-9-3 30-17 16-17-16ZM18 29l12 5-7 3ZM46 29l-12 5 7 3ZM27 43l5 5 5-5Z" fill-rule="evenodd"/>',
    mystic:'<circle cx="32" cy="32" r="22" fill="none" stroke="currentColor" stroke-width="3"/><path d="M9 32q23-26 46 0-23 26-46 0Z" fill="none" stroke="currentColor" stroke-width="3"/><circle cx="32" cy="32" r="7"/>',
    star:'<path d="m32 7 6 17 19 1-15 12 5 20-15-12-15 12 5-20L7 25l19-1Z"/>',
    crown:'<path d="m9 17 10 7 5-14 8 14 8-14 5 14 10-7-6 34H15Z" fill="none" stroke="currentColor" stroke-width="3"/><path d="m24 42 8-12 8 12-8 11Z"/>',
    diamond:'<path d="m32 7 24 25-24 25L8 32Zm0 10L18 32l14 15 14-15Z" fill-rule="evenodd"/>',
    arrow:'<path d="M9 48 44 13M31 13h15v15M10 36l10 2 2 11" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round"/><path d="M35 16 17 10Q40 32 54 48L47 29" fill="none" stroke="currentColor" stroke-width="2"/>',
    widow:'<path d="M17 10h30L32 32ZM17 54h30L32 32Z"/>',
    claws:'<path d="m12 8 9 36-3 14ZM27 5l10 39-5 16ZM44 8l10 36-5 14Z"/>',
    deadpool:'<path d="M30 9a23 23 0 0 0 0 46ZM34 9v46a23 23 0 0 0 0-46Z"/><path d="m14 27 11 5-4 6-7-2ZM50 27l-11 5 4 6 7-2Z" fill="#fff"/>',
    horns:'<path d="M15 14 23 6l2 15h14l2-15 8 8-2 32-15 11-15-11ZM20 30l9 4-7 3ZM44 30l-9 4 7 3Z" fill-rule="evenodd"/>',
    skull:'<path d="M12 29q0-23 20-23t20 23v13l-8 3v12h-6V44h-3v13h-6V44h-3v13h-6V45l-8-3Zm6-4v12l11-3v-7Zm28 0-11 2v7l11 3ZM28 40h8l-4-7Z" fill-rule="evenodd"/>',
    insect:'<path d="M32 13v42M25 23 18 12M39 23l7-11M25 34 12 27M39 34l13-7M26 42 15 53M38 42l11 11" stroke="currentColor" stroke-width="3" fill="none"/><ellipse cx="32" cy="33" rx="9" ry="17"/><circle cx="32" cy="13" r="6"/>',
    wings:'<path d="m30 29-21-14 3 18 17 8-17-3 3 8 15 4ZM34 29l21-14-3 18-17 8 17-3-3 8-15 4Z"/><circle cx="32" cy="24" r="4"/>',
    rings:'<g fill="none" stroke="currentColor" stroke-width="3"><circle cx="32" cy="32" r="22"/><circle cx="32" cy="32" r="16"/><circle cx="32" cy="32" r="9"/></g>',
    moon:'<path d="M43 9a24 24 0 1 0 12 37A23 23 0 0 1 43 9Z"/>',
    bolt:'<path d="m36 6-22 29h17l-6 23 26-34H34Z"/>',
    tree:'<path d="M25 55 26 38 17 31 16 15l8 11 5-4-2-14 9 14 9-6-3 15-5 8 3 16Z"/><path d="M25 32h14" stroke="#fff" stroke-width="2"/>',
    rocket:'<path d="M24 35 18 45l-5-16 6-8 26 0 6 8-5 16-6-10ZM23 15l-4-9-9 14ZM41 15l4-9 9 14ZM23 27l8 3-7 5ZM41 27l-8 3 7 5ZM27 40l5 6 5-6Z" fill-rule="evenodd"/>',
    blades:'<path d="m10 11 7-4 34 44-4 5ZM47 7l7 4-34 45-7-5Z"/>',
    surf:'<ellipse cx="32" cy="32" rx="9" ry="27" transform="rotate(35 32 32)" fill="none" stroke="currentColor" stroke-width="4"/><path d="m17 47 29-31" stroke="currentColor" stroke-width="3"/>',
    x:'<circle cx="32" cy="32" r="23" fill="none" stroke="currentColor" stroke-width="4"/><path d="m18 15 14 12 14-12 5 5-14 12 14 12-5 5-14-12-14 12-5-5 14-12-14-12Z"/>',
    visor:'<path d="M8 23q24-12 48 0v17q-24 12-48 0Zm5 4v9q19 8 38 0v-9q-19-8-38 0Z" fill-rule="evenodd"/>',
    phoenix:'<path d="m32 8 6 14 17-12-9 20 12-5-12 15-12 17-2-16-2 16-12-17L6 25l12 5-9-20 17 12Z"/>',
    four:'<circle cx="32" cy="32" r="23" fill="none" stroke="currentColor" stroke-width="3"/><path d="M36 16 19 36h24M36 16v33" fill="none" stroke="currentColor" stroke-width="5" stroke-linejoin="round"/>',
    flame:'<path d="M34 6q-3 16 10 22 8-4 6-10 19 26-1 37H18Q1 43 14 24q-2 10 6 13Q29 20 34 6Zm-2 30q-16 19 0 20 16-1 0-20Z" fill-rule="evenodd"/>',
    acorn:'<path d="M19 26h26l-3 24-10 8-10-8Z"/><path d="M14 26q0-16 18-16t18 16ZM29 11V6h6v5"/>',
    chain:'<g fill="none" stroke="currentColor" stroke-width="4"><rect x="8" y="19" width="28" height="16" rx="8" transform="rotate(-35 22 27)"/><rect x="28" y="29" width="28" height="16" rx="8" transform="rotate(-35 42 37)"/></g>',
    dragon:'<path d="m45 6-11 13 15-1-10 9 14 5-12 6 6 8-13-3 1 13-14-9-10 6 6-16-5-7 12-5-8-8 16 2Z"/>',
    bat:'<path d="m6 19 11 8 7-1 3-13 5 6 5-6 3 13 7 1 11-8-3 24q-9-8-15 1l-8 9-8-9q-6-9-15-1Z"/>',
    super:'<path d="M8 19 18 9h28l10 10-24 37Zm7 2 17 25 17-25-7-6H22Z" fill-rule="evenodd"/><path d="M41 21H25v5h11v5H25v5h14l6-10H30v-2h11Z"/>',
    wonder:'<path d="m6 18 15 13 11-11 11 11 15-13-8 19-7 8-11-9-11 9-7-8Zm8 3 7 6 11-11 11 11 7-6-7 1-11-11-11 11Z"/>',
    trident:'<path d="M32 8v48M14 12v14q0 7 18 7t18-7V12M8 17l6-9 6 9M26 17l6-9 6 9M44 17l6-9 6 9" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>',
    lantern:'<circle cx="32" cy="32" r="14" fill="none" stroke="currentColor" stroke-width="5"/><path d="M18 10h28v7H18ZM18 47h28v7H18ZM23 15v8M41 15v8M23 41v8M41 41v8" stroke="currentColor" stroke-width="3"/>',
    circuit:'<path d="M46 17a21 21 0 1 0 0 30M32 12v13h20M31 52V39h21" fill="none" stroke="currentColor" stroke-width="5"/><circle cx="48" cy="32" r="5"/>',
    bird:'<path d="m6 15 26 16L58 15 48 38l-10 5-6 13-6-13-10-5Z"/>',
    r:'<path d="M20 10v45h7V37h5l11 18h9L39 35q13-6 9-17-3-8-15-8Zm7 7h7q10 0 7 9-1 4-7 4h-7Z" fill-rule="evenodd"/>',
    hood:'<path d="M13 35q0-27 19-27t19 27v14l-19 9-19-9Zm6-7 11 8-5 3-7-4ZM45 28l-11 8 5 3 7-4Z" fill-rule="evenodd"/>',
    cross:'<path d="M12 10 32 26 52 10v10L37 32l15 12v10L32 38 12 54V44l15-12-15-12Z"/>',
    magic:'<path d="M15 14h34v19H15Z"/><path d="M8 33h48v5H8ZM18 51l33-13" stroke="currentColor" stroke-width="4"/><path d="m9 42 2 4 5 1-5 2-2 4-2-4-4-2 4-1Z"/>',
    fate:'<path d="M13 25q0-19 19-19t19 19v19L32 58 13 44Zm13 1-10 4 10 3ZM38 26l10 4-10 3ZM29 24v27h6V24Z" fill-rule="evenodd"/>',
    beetle:'<ellipse cx="32" cy="34" rx="16" ry="20"/><path d="M32 15v40M24 15 17 8M40 15l7-7M17 25l-8-6M47 25l8-6M17 37l-9 5M47 37l9 5M22 50l-9 7M42 50l9 7" fill="none" stroke="currentColor" stroke-width="3"/><path d="M32 20v30" stroke="#fff" stroke-width="2"/>',
    hawk:'<path d="m8 13 24 13L56 13 45 42 35 48 32 56 29 48 19 42ZM27 24l5-15 5 15Z"/>',
    raven:'<path d="M5 23 25 32 32 9l7 23 20-9-10 21-11 5-6 9-6-9-11-5Z"/><circle cx="32" cy="30" r="4" fill="#fff"/>',
    sun:'<circle cx="32" cy="32" r="12"/><path d="M32 5v10M32 49v10M5 32h10M49 32h10M13 13l7 7M44 44l7 7M13 51l7-7M44 20l7-7" stroke="currentColor" stroke-width="4"/>',
    paw:'<ellipse cx="32" cy="42" rx="13" ry="12"/><ellipse cx="14" cy="26" rx="6" ry="9" transform="rotate(-25 14 26)"/><ellipse cx="26" cy="18" rx="5" ry="8"/><ellipse cx="39" cy="18" rx="5" ry="8"/><ellipse cx="51" cy="26" rx="6" ry="9" transform="rotate(25 51 26)"/>',
    ankh:'<path d="M32 32q-14-7-14-15T32 6q14 3 14 11T32 32Zm0 0v25M16 38h32" fill="none" stroke="currentColor" stroke-width="4"/>',
    atom:'<g fill="none" stroke="currentColor" stroke-width="2.5"><ellipse cx="32" cy="32" rx="25" ry="10"/><ellipse cx="32" cy="32" rx="25" ry="10" transform="rotate(60 32 32)"/><ellipse cx="32" cy="32" rx="25" ry="10" transform="rotate(120 32 32)"/></g><circle cx="32" cy="32" r="5"/>',
    bow:'<path d="M17 8q32 24 0 48V8M17 32h39M47 23l9 9-9 9" fill="none" stroke="currentColor" stroke-width="4" stroke-linejoin="round"/>',
    sword:'<path d="m30 8 5-3 7 9-8 27-6-3 2-30ZM16 37l29 9-3 6-29-9ZM24 47l7 2-3 11-7-2Z"/>',
    eye:'<path d="M5 32q27-35 54 0-27 35-54 0Z" fill="none" stroke="currentColor" stroke-width="3"/><circle cx="32" cy="32" r="9"/><circle cx="32" cy="32" r="3" fill="#fff"/>',
    web:'<g fill="none" stroke="currentColor" stroke-width="2"><path d="M32 6v52M6 32h52M13 13l38 38M13 51l38-38M32 13 45 19 51 32 45 45 32 51 19 45 13 32 19 19ZM32 23l6 3 3 6-3 6-6 3-6-3-3-6 3-6Z"/></g>'
  };
  const data = {
    Marvel:[
      ['Spider-Man','spider','#e32839','#101827'],['Miles Morales','spider','#151827','#ef334f'],['Spider-Gwen','spider','#f9fafb','#d62e91'],['Spider-Woman','spider','#ac1635','#ffdc60'],['Silk','web','#242631','#ff5871'],
      ['Iron Man','mask','#ad2234','#ffdc8a'],['Captain America','shield','#205baf','#fff'],['Thor','hammer','#46677e','#fff'],['Hulk','fist','#398a39','#fff'],['Black Panther','panther','#211832','#d9c6ff'],
      ['Doctor Strange','mystic','#8b241b','#ffd08a'],['Captain Marvel','star','#183e88','#ffdd66'],['Scarlet Witch','crown','#931b38','#ffcad7'],['Vision','diamond','#71365e','#fff4ad'],['Hawkeye','arrow','#5c278d','#fff'],
      ['Black Widow','widow','#141826','#ed3655'],['Wolverine','claws','#f8cf39','#151827'],['Deadpool','deadpool','#c32239','#101827'],['Daredevil','horns','#a61f32','#fff'],['Punisher','skull','#151827','#fff'],
      ['Ant-Man','insect','#bd2440','#e0e6ef'],['Wasp','wings','#f5be3a','#182133'],['Falcon','wings','#ad2437','#fff'],['Winter Soldier','star','#343b4e','#e0e6ef'],['War Machine','mask','#3c4352','#e0e6ef'],
      ['Shang-Chi','rings','#a62621','#ffcc64'],['Moon Knight','moon','#f2f4fa','#323b55'],['Ms. Marvel','bolt','#1258a1','#f8c638'],['She-Hulk','fist','#61329a','#a8f1a2'],['Star-Lord','mask','#933339','#a9eaff'],
      ['Groot','tree','#785039','#d2f3a8'],['Rocket Raccoon','rocket','#8c4828','#fff1d0'],['Drax','blades','#315c5b','#fd6863'],['Gamora','sword','#386f41','#f3da65'],['Silver Surfer','surf','#c4d3e0','#253954'],
      ['Storm','bolt','#eef4fa','#273755'],['Cyclops','visor','#224b97','#ff595e'],['Jean Grey','phoenix','#356337','#ffe392'],['Rogue','x','#f5d132','#216633'],['Nightcrawler','horns','#162d6a','#f95861'],
      ['Beast','paw','#254c98','#c6e8ff'],['Professor X','x','#34345c','#f8db70'],['Iceman','diamond','#a7e3f1','#225779'],['Colossus','fist','#ac2537','#ced6e1'],['Gambit','diamond','#582555','#ffb3da'],
      ['Mr. Fantastic','four','#2755a8','#fff'],['Invisible Woman','four','#3685ba','#fff'],['Human Torch','flame','#d7531d','#ffdf78'],['The Thing','four','#b76421','#fff1b6'],['Nova','star','#1c3b80','#ffd573'],
      ['Squirrel Girl','acorn','#89542f','#fff0cf'],['Luke Cage','chain','#edbd29','#172033'],['Iron Fist','dragon','#206842','#fbe677'],['Jessica Jones','wings','#43334e','#ece3fc'],['Blade','blades','#181e27','#f05761'],
      ['Ghost Rider','flame','#231c26','#ffa951'],['Venom','spider','#131820','#fff'],['Elektra','blades','#b52135','#fff'],['Quicksilver','bolt','#a6d8ed','#234a72'],['Wiccan','mystic','#23374f','#f35b6a']
    ],
    DC:[
      ['Batman','bat','#f0c430','#111827'],['Superman','super','#175ba8','#ffe56e'],['Wonder Woman','wonder','#ae263e','#ffe383'],['The Flash','bolt','#c32b38','#ffe572'],['Aquaman','trident','#cf8b25','#183e3a'],
      ['Green Lantern','lantern','#257646','#fff'],['Cyborg','circuit','#5c6b7c','#f3f8ff'],['Shazam','bolt','#b82737','#ffe177'],['Green Arrow','arrow','#246043','#d5ef9c'],['Black Canary','bird','#e6b331','#172033'],
      ['Supergirl','super','#2065ac','#fff1a0'],['Nightwing','bird','#151c29','#48bbff'],['Robin','r','#b32832','#ffe369'],['Batgirl','bat','#673a8a','#ffde72'],['Red Hood','hood','#25212c','#ff5f62'],
      ['Red Robin','r','#902536','#fff5be'],['Martian Manhunter','cross','#2f7058','#ff6961'],['Zatanna','magic','#292042','#cde8ff'],['Doctor Fate','fate','#d4ab44','#243352'],['Blue Beetle','beetle','#143f9b','#65d3ff'],
      ['Booster Gold','star','#dbb13c','#204d87'],['Hawkman','hawk','#92332b','#ffe07b'],['Hawkgirl','hawk','#825529','#ffd968'],['Raven','raven','#513075','#e9dafa'],['Starfire','sun','#69328e','#ffc16b'],
      ['Beast Boy','paw','#32853b','#deffc0'],['Constantine','ankh','#77654c','#fff3cf'],['Plastic Man','mask','#ad2634','#fff'],['Power Girl','diamond','#eef2f6','#b92337'],['Black Lightning','bolt','#202232','#88caff'],
      ['Static Shock','bolt','#193669','#fbde55'],['Firestorm','flame','#d04028','#ffe76e'],['Vixen','paw','#ae652c','#ffe0a7'],['The Atom','atom','#224a97','#ff6b70'],['Steel','super','#58697c','#e8edf4'],
      ['Huntress','bow','#552b7b','#fff'],['Batwoman','bat','#1e1d2a','#f44363'],['John Stewart','lantern','#194f3a','#c6f5c9'],['Jessica Cruz','lantern','#3d7a45','#edffdf'],['Wally West','bolt','#a0202d','#ffe668'],
      ['Kid Flash','bolt','#f3ce3a','#ac2438'],['Aqualad','trident','#25384b','#bce7ef'],['Donna Troy','wonder','#232638','#dae8f9'],['Superboy','super','#212331','#f55261'],['Stargirl','star','#245db5','#fff'],
      ['Mister Miracle','eye','#bd2e37','#ffdc67'],['Big Barda','mask','#b06a27','#fff1b2'],['Orion','star','#9c2933','#fff1cf'],['Black Adam','bolt','#1c2229','#e7c665'],['Captain Atom','atom','#b4c3d3','#343f58']
    ]
  };
  const all=Object.entries(data).flatMap(([universe,rows])=>rows.map(([name,symbol,color,ink])=>({id:name.toLowerCase().replace(/[^a-z0-9]+/g,'-'),name,symbol,color,ink,universe})));
  const find=id=>all.find(hero=>hero.id===id)||all[0];
  const validImage=value=>typeof value==='string'&&value.length<=220000&&/^data:image\/(?:png|jpeg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(value);
  function validate(value){
    const id=all.some(hero=>hero.id===value?.id)?value.id:'spider-man';
    return {version:1,id,color:/^#[a-f0-9]{6}$/i.test(value?.color||'')?value.color:null,custom:validImage(value?.custom)?value.custom:null};
  }
  function appearance(value){
    const preference=validate(value),hero=find(preference.id),color=preference.color||hero.color;
    const rgb=[1,3,5].map(index=>parseInt(color.slice(index,index+2),16));
    const ink=preference.color?(rgb[0]*.299+rgb[1]*.587+rgb[2]*.114>155?'#111827':'#fff'):hero.ink;
    return {name:preference.custom?'Custom logo':hero.name,color,ink,
      html:preference.custom?`<img src="${preference.custom}" alt="">`:`<svg viewBox="0 0 64 64" aria-hidden="true" xmlns="http://www.w3.org/2000/svg" fill="currentColor">${symbols[hero.symbol]}</svg>`};
  }
  window.AtlasHeroes={all,find,validate,appearance,validImage};
})();
