/* Where to take a found pet: local animal control, shelters, rescues and foster programs, by ZIP.
   Add a region by listing its ZIP codes and places. Check details with each organisation before adding;
   hours change, so the page links to each site rather than promising times. */
window.TMP_RESOURCES = {
  regions: [
    {
      id: "san-mateo-county",
      name: "San Mateo County",
      zips: ["94002", "94005", "94010", "94011", "94014", "94015", "94016", "94017", "94018", "94019", "94020", "94021", "94025", "94026", "94027", "94028", "94030", "94037", "94038", "94044", "94060", "94061", "94062", "94063", "94064", "94065", "94066", "94070", "94074", "94080", "94083", "94128", "94401", "94402", "94403", "94404", "94497"],
      towns: ["atherton", "belmont", "brisbane", "burlingame", "colma", "daly city", "east palo alto", "foster city", "half moon bay", "hillsborough", "menlo park", "millbrae", "pacifica", "portola valley", "redwood city", "san bruno", "san carlos", "san mateo", "south san francisco", "woodside"],
      holdNote: "Stray pets brought to the county shelter are held for four working days before they can be offered for adoption, so report quickly.",
      places: [
        {
          kind: "report", name: "Peninsula Humane Society & SPCA — Coyote Point Shelter",
          what: "County animal control shelter for all 20 cities and towns. Lost & found reports, stray intake, free microchip scans. If you can't keep a found pet, bring it here.",
          address: "12 Airport Blvd, San Mateo, CA 94401", phone: "650-340-7022", url: "https://phs-spca.org/lost-found/",
        },
        {
          kind: "report", name: "Animal Rescue & Control (24/7 dispatch)",
          what: "Injured, dangerous or trapped animal, or a stray you can't safely approach. Staffed 24 hours a day.",
          phone: "650-340-8200", url: "https://phs-spca.org/",
        },
        {
          kind: "foster", name: "PHS/SPCA Foster Care Program",
          what: "Volunteers (18+) foster shelter dogs, kittens, rabbits and guinea pigs at home until they're ready for adoption.",
          url: "https://phs-spca.org/",
        },
        {
          kind: "rescue", name: "Pets In Need — Redwood City", nokill: true,
          what: "Northern California's first no-kill shelter. Rescues dogs and cats from crowded public shelters; adopt, foster or volunteer here. Not a drop-off point for found strays.",
          address: "871 5th Ave, Redwood City, CA 94063", phone: "650-367-1405", url: "https://www.petsinneed.org/",
        },
      ],
    },
  ],
  everywhere: [
    { kind: "online", name: "Petco Love Lost", what: "Free national photo-matching database. List the found pet there too.", url: "https://lost.petcolove.org/" },
    { kind: "online", name: "PawBoost", what: "Free found-pet alert to local Facebook pages and e-mail lists.", url: "https://www.pawboost.com/report" },
  ],
};
