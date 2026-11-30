export default [
 {
  "key": "small",
  "name": "Small house",
  "kind": "suburb",
  "w": 15.0,
  "d": 25.0,
  "note": "",
  "lines": {
   "curb": 12.5,
   "sidewalk_outer": 10.5,
   "property": 9.0,
   "house_front": -0.5
  },
  "street": {
   "z": 16.5,
   "width": 8.0
  },
  "sidewalk": {
   "x": 0,
   "z": 9.75,
   "w": 15.0,
   "d": 1.5
  },
  "house": {
   "x": -0.6,
   "z": -4.5,
   "w": 9.0,
   "d": 8.0,
   "floors": 1,
   "roof": "gable-front"
  },
  "garages": [],
  "drive": {
   "x": 5.6,
   "z": 2.0,
   "w": 3.0,
   "d": 21.0,
   "surface": "concrete"
  },
  "walks": [
   {
    "x": -0.5999999999999999,
    "z": 5.35,
    "w": 1.4,
    "d": 7.3,
    "name": "front walk",
    "drivable": true
   }
  ],
  "lawns": [
   {
    "x": -4.1,
    "z": 5.199999999999999,
    "w": 5.6000000000000005,
    "d": 6.999999999999999
   },
   {
    "x": 2.0999999999999996,
    "z": 5.199999999999999,
    "w": 3.9999999999999996,
    "d": 6.999999999999999
   }
  ],
  "verge": {
   "x": 0,
   "z": 11.5,
   "w": 15.0,
   "d": 2.0,
   "mowable": false,
   "look": "already mowed"
  },
  "front_fence": {
   "type": "white picket",
   "h": 0.9,
   "z": 9.0,
   "from_x": -7.5,
   "to_x": 4.1,
   "gap": "driveway",
   "gates": [
    {
     "x": -0.6,
     "w": 1.4,
     "open": false
    }
   ]
  },
  "menu_zones": [
   {
    "kind": "left the yard (sidewalk, verge, street)",
    "x": 0,
    "z": 14.95,
    "w": 55.0,
    "d": 11.1
   }
  ],
  "porch": {
   "x": -0.5999999999999999,
   "z": 0.6000000000000001,
   "w": 8.0,
   "d": 2.2,
   "name": "veranda",
   "covered": true,
   "railing": true,
   "steps_x": -0.6,
   "steps_w": 1.4
  },
  "beds": [
   {
    "x": -5.75,
    "z": 0.6000000000000001,
    "w": 2.3000000000000007,
    "d": 2.2
   },
   {
    "x": 3.75,
    "z": 0.6000000000000001,
    "w": 0.6999999999999997,
    "d": 2.2
   }
  ],
  "trees": [
   {
    "x": -4.0,
    "z": 11.5,
    "canopy": 2.6,
    "trunk": 0.25,
    "name": "street tree"
   }
  ],
  "bushes": [
   {
    "x": -6.3,
    "z": 0.6000000000000001,
    "r": 0.5
   }
  ],
  "holes": [],
  "mailbox": {
   "x": 3.5999999999999996,
   "z": 12.1
  },
  "fence": {
   "type": "white picket",
   "h": 0.9,
   "sides": "left,right from property line to house front; privacy 1.8 m behind house"
  },
  "start": {
   "x": -4.8,
   "z": 5.4,
   "heading": -1.5707963
  },
  "mow_area_m2": 67,
  "mow_minutes_at_1_3": 2,
  "neighbors": [
   {
    "side": "street",
    "x": -31.0,
    "z": -3.5,
    "yaw": 0,
    "type": "ranch",
    "w": 13.0,
    "d": 8.0,
    "floors": 1,
    "roof": "hip",
    "garage": "side",
    "lawn": {
     "x": -30.0,
     "z": 4.75,
     "w": 13.0,
     "d": 7.5
    },
    "tree": {
     "x": -27.5,
     "z": 11.5,
     "canopy": 2.6
    }
   },
   {
    "side": "street",
    "x": -14.5,
    "z": -5.300000000000001,
    "yaw": 0,
    "type": "colonial",
    "w": 10.0,
    "d": 8.0,
    "floors": 2,
    "roof": "side-gable",
    "garage": null,
    "lawn": {
     "x": -15.0,
     "z": 3.8499999999999996,
     "w": 13.0,
     "d": 9.3
    },
    "tree": {
     "x": -18.0,
     "z": 11.5,
     "canopy": 2.6
    }
   },
   {
    "side": "street",
    "x": 14.5,
    "z": -4.15,
    "yaw": 0,
    "type": "cape",
    "w": 9.0,
    "d": 8.5,
    "floors": 1,
    "roof": "front-gable",
    "garage": null,
    "lawn": {
     "x": 15.0,
     "z": 4.55,
     "w": 13.0,
     "d": 7.9
    },
    "tree": {
     "x": 18.0,
     "z": 11.5,
     "canopy": 2.6
    }
   },
   {
    "side": "street",
    "x": 31.0,
    "z": -5.699999999999999,
    "yaw": 0,
    "type": "split",
    "w": 12.0,
    "d": 8.0,
    "floors": 2,
    "roof": "side-gable",
    "garage": "front",
    "lawn": {
     "x": 30.0,
     "z": 3.6500000000000004,
     "w": 13.0,
     "d": 9.7
    },
    "tree": {
     "x": 28.0,
     "z": 11.5,
     "canopy": 2.6
    }
   },
   {
    "side": "across",
    "x": -15.0,
    "z": 35.25,
    "yaw": 3.141592653589793,
    "type": "cape",
    "w": 9.0,
    "d": 8.5,
    "floors": 1,
    "roof": "front-gable",
    "garage": null,
    "lawn": {
     "x": -15.0,
     "z": 27.5,
     "w": 13.0,
     "d": 6.0
    },
    "tree": null
   },
   {
    "side": "across",
    "x": 0.0,
    "z": 35.0,
    "yaw": 3.141592653589793,
    "type": "split",
    "w": 12.0,
    "d": 8.0,
    "floors": 2,
    "roof": "side-gable",
    "garage": "front",
    "lawn": {
     "x": 0.0,
     "z": 27.5,
     "w": 13.0,
     "d": 6.0
    },
    "tree": null
   },
   {
    "side": "across",
    "x": 15.0,
    "z": 35.0,
    "yaw": 3.141592653589793,
    "type": "bungalow",
    "w": 8.5,
    "d": 8.0,
    "floors": 1,
    "roof": "front-gable",
    "garage": null,
    "lawn": {
     "x": 15.0,
     "z": 27.5,
     "w": 13.0,
     "d": 6.0
    },
    "tree": null
   }
  ]
 },
 {
  "key": "medium",
  "name": "Medium house",
  "kind": "suburb",
  "w": 20.0,
  "d": 26.0,
  "note": "",
  "lines": {
   "curb": 13.0,
   "sidewalk_outer": 11.0,
   "property": 9.5,
   "house_front": -0.5
  },
  "street": {
   "z": 17.0,
   "width": 8.0
  },
  "sidewalk": {
   "x": 0,
   "z": 10.25,
   "w": 20.0,
   "d": 1.5
  },
  "house": {
   "x": -0.7,
   "z": -4.75,
   "w": 11.0,
   "d": 8.5,
   "floors": 2,
   "roof": "side-gable"
  },
  "garages": [
   {
    "x": 7.1000000000000005,
    "z": -4.0,
    "w": 4.6,
    "d": 7.0,
    "doors": 1,
    "door_open": true,
    "wall": 0.2
   }
  ],
  "drive": {
   "x": 7.1000000000000005,
   "z": 6.25,
   "w": 3.6,
   "d": 13.5,
   "surface": "concrete"
  },
  "walks": [
   {
    "x": 2.5500000000000003,
    "z": 0.7,
    "w": 5.500000000000001,
    "d": 1.2000000000000002,
    "name": "walk to driveway"
   }
  ],
  "lawns": [
   {
    "x": -2.05,
    "z": 5.25,
    "w": 14.700000000000001,
    "d": 7.8999999999999995
   }
  ],
  "verge": {
   "x": 0,
   "z": 12.0,
   "w": 20.0,
   "d": 2.0,
   "mowable": false,
   "look": "already mowed"
  },
  "front_fence": {
   "type": "white picket",
   "h": 0.9,
   "z": 9.5,
   "from_x": -10.0,
   "to_x": 5.300000000000001,
   "gap": "driveway",
   "gates": []
  },
  "menu_zones": [
   {
    "kind": "left the yard (sidewalk, verge, street)",
    "x": 0,
    "z": 15.45,
    "w": 60.0,
    "d": 11.1
   },
   {
    "kind": "entered the garage",
    "x": 7.1000000000000005,
    "z": -4.6,
    "w": 3.9999999999999996,
    "d": 5.4
   }
  ],
  "porch": {
   "x": -1.5,
   "z": 0.19999999999999996,
   "w": 2.5999999999999996,
   "d": 1.4,
   "name": "stoop"
  },
  "beds": [
   {
    "x": -6.1,
    "z": 0.4,
    "w": 6.6000000000000005,
    "d": 1.8
   },
   {
    "x": 2.5500000000000003,
    "z": -0.2,
    "w": 5.500000000000001,
    "d": 0.6
   }
  ],
  "trees": [
   {
    "x": -5.5,
    "z": 5.3,
    "canopy": 3.2,
    "trunk": 0.3,
    "name": "front yard maple"
   },
   {
    "x": 2.5,
    "z": 12.0,
    "canopy": 2.6,
    "trunk": 0.25,
    "name": "street tree"
   }
  ],
  "holes": [
   {
    "x": -5.5,
    "z": 5.3,
    "r": 0.55,
    "kind": "mulch ring"
   }
  ],
  "bushes": [
   {
    "x": -8.4,
    "z": 0.09999999999999998,
    "r": 0.5
   },
   {
    "x": -7.7,
    "z": 0.09999999999999998,
    "r": 0.5
   },
   {
    "x": -7.0,
    "z": 0.09999999999999998,
    "r": 0.5
   },
   {
    "x": -6.3,
    "z": 0.09999999999999998,
    "r": 0.5
   },
   {
    "x": -5.6,
    "z": 0.09999999999999998,
    "r": 0.5
   },
   {
    "x": -4.9,
    "z": 0.09999999999999998,
    "r": 0.5
   },
   {
    "x": -4.2,
    "z": 0.09999999999999998,
    "r": 0.5
   }
  ],
  "mailbox": {
   "x": 4.800000000000001,
   "z": 12.6
  },
  "fence": {
   "type": "white picket",
   "h": 0.9,
   "sides": "left,right to house front; privacy behind"
  },
  "start": {
   "x": -7.0,
   "z": 8.7,
   "heading": 1.5707963267948966
  },
  "mow_area_m2": 115,
  "mow_minutes_at_1_3": 4,
  "neighbors": [
   {
    "side": "street",
    "x": -41.0,
    "z": -3.75,
    "yaw": 0,
    "type": "cape",
    "w": 9.0,
    "d": 8.5,
    "floors": 1,
    "roof": "front-gable",
    "garage": null,
    "lawn": {
     "x": -40.0,
     "z": 5.0,
     "w": 18.0,
     "d": 8.0
    },
    "tree": {
     "x": -37.5,
     "z": 12.0,
     "canopy": 2.6
    }
   },
   {
    "side": "street",
    "x": -19.5,
    "z": -5.300000000000001,
    "yaw": 0,
    "type": "split",
    "w": 12.0,
    "d": 8.0,
    "floors": 2,
    "roof": "side-gable",
    "garage": "front",
    "lawn": {
     "x": -20.0,
     "z": 4.1,
     "w": 18.0,
     "d": 9.8
    },
    "tree": {
     "x": -23.0,
     "z": 12.0,
     "canopy": 2.6
    }
   },
   {
    "side": "street",
    "x": 19.5,
    "z": -3.9000000000000004,
    "yaw": 0,
    "type": "bungalow",
    "w": 8.5,
    "d": 8.0,
    "floors": 1,
    "roof": "front-gable",
    "garage": null,
    "lawn": {
     "x": 20.0,
     "z": 4.8,
     "w": 18.0,
     "d": 8.4
    },
    "tree": {
     "x": 23.0,
     "z": 12.0,
     "canopy": 2.6
    }
   },
   {
    "side": "street",
    "x": 41.0,
    "z": -5.699999999999999,
    "yaw": 0,
    "type": "ranch",
    "w": 13.0,
    "d": 8.0,
    "floors": 1,
    "roof": "hip",
    "garage": "side",
    "lawn": {
     "x": 40.0,
     "z": 3.9000000000000004,
     "w": 18.0,
     "d": 10.2
    },
    "tree": {
     "x": 38.0,
     "z": 12.0,
     "canopy": 2.6
    }
   },
   {
    "side": "across",
    "x": -20.0,
    "z": 35.5,
    "yaw": 3.141592653589793,
    "type": "split",
    "w": 12.0,
    "d": 8.0,
    "floors": 2,
    "roof": "side-gable",
    "garage": "front",
    "lawn": {
     "x": -20.0,
     "z": 28.0,
     "w": 18.0,
     "d": 6.0
    },
    "tree": null
   },
   {
    "side": "across",
    "x": 0.0,
    "z": 35.5,
    "yaw": 3.141592653589793,
    "type": "bungalow",
    "w": 8.5,
    "d": 8.0,
    "floors": 1,
    "roof": "front-gable",
    "garage": null,
    "lawn": {
     "x": 0.0,
     "z": 28.0,
     "w": 18.0,
     "d": 6.0
    },
    "tree": null
   },
   {
    "side": "across",
    "x": 20.0,
    "z": 35.5,
    "yaw": 3.141592653589793,
    "type": "ranch",
    "w": 13.0,
    "d": 8.0,
    "floors": 1,
    "roof": "hip",
    "garage": "side",
    "lawn": {
     "x": 20.0,
     "z": 28.0,
     "w": 18.0,
     "d": 6.0
    },
    "tree": null
   }
  ]
 },
 {
  "key": "big",
  "name": "Big house",
  "kind": "suburb",
  "w": 32.0,
  "d": 31.5,
  "note": "",
  "lines": {
   "curb": 15.75,
   "sidewalk_outer": 13.75,
   "property": 12.25,
   "house_front": -1.75
  },
  "street": {
   "z": 19.75,
   "width": 8.0
  },
  "sidewalk": {
   "x": 0,
   "z": 13.0,
   "w": 32.0,
   "d": 1.5
  },
  "house": {
   "x": -0.7,
   "z": -6.75,
   "w": 17.0,
   "d": 10.0,
   "floors": 2,
   "roof": "hip"
  },
  "garages": [
   {
    "x": 11.5,
    "z": -5.45,
    "w": 7.4,
    "d": 7.4,
    "doors": 2,
    "door_open": true,
    "wall": 0.2
   }
  ],
  "drive": {
   "x": 11.5,
   "z": 7.0,
   "w": 6.0,
   "d": 17.5,
   "surface": "concrete"
  },
  "walks": [
   {
    "x": 5.15,
    "z": -0.10000000000000009,
    "w": 6.7,
    "d": 1.2999999999999998,
    "name": "walk to driveway"
   }
  ],
  "lawns": [
   {
    "x": -3.3499999999999996,
    "z": 6.25,
    "w": 23.7,
    "d": 11.399999999999999
   }
  ],
  "verge": {
   "x": 0,
   "z": 14.75,
   "w": 32.0,
   "d": 2.0,
   "mowable": false,
   "look": "already mowed"
  },
  "front_fence": {
   "type": "white picket",
   "h": 0.9,
   "z": 12.25,
   "from_x": -16.0,
   "to_x": 8.5,
   "gap": "driveway",
   "gates": []
  },
  "menu_zones": [
   {
    "kind": "left the yard (sidewalk, verge, street)",
    "x": 0,
    "z": 18.2,
    "w": 72.0,
    "d": 11.1
   },
   {
    "kind": "entered the garage",
    "x": 11.5,
    "z": -6.05,
    "w": 6.800000000000001,
    "d": 5.800000000000001
   }
  ],
  "porch": {
   "x": -0.7000000000000001,
   "z": -0.6499999999999999,
   "w": 5.0,
   "d": 2.2,
   "name": "covered porch",
   "covered": true,
   "railing": false,
   "steps_x": -0.7,
   "steps_w": 1.6
  },
  "beds": [
   {
    "x": -9.2,
    "z": -0.6000000000000001,
    "w": 12.0,
    "d": 2.3
   },
   {
    "x": 5.15,
    "z": -1.25,
    "w": 6.7,
    "d": 1.0
   },
   {
    "x": -8.0,
    "z": 7.25,
    "r": 2.2,
    "kind": "island bed (circle)"
   }
  ],
  "trees": [
   {
    "x": 4.5,
    "z": 5.75,
    "canopy": 4.6,
    "trunk": 0.45,
    "name": "front yard oak"
   },
   {
    "x": -8.0,
    "z": 7.25,
    "canopy": 1.8,
    "trunk": 0.18,
    "name": "ornamental tree in island bed"
   },
   {
    "x": -12.0,
    "z": 14.75,
    "canopy": 2.8,
    "trunk": 0.25,
    "name": "street tree"
   },
   {
    "x": 0.0,
    "z": 14.75,
    "canopy": 2.8,
    "trunk": 0.25,
    "name": "street tree"
   }
  ],
  "holes": [
   {
    "x": 4.5,
    "z": 5.75,
    "r": 0.75,
    "kind": "mulch ring"
   },
   {
    "x": -8.0,
    "z": 7.25,
    "r": 2.2,
    "kind": "island bed"
   }
  ],
  "bushes": [
   {
    "x": -14.0,
    "z": -1.0,
    "r": 0.6
   },
   {
    "x": -13.1,
    "z": -1.0,
    "r": 0.6
   },
   {
    "x": -12.2,
    "z": -1.0,
    "r": 0.6
   },
   {
    "x": -11.3,
    "z": -1.0,
    "r": 0.6
   },
   {
    "x": -10.4,
    "z": -1.0,
    "r": 0.6
   },
   {
    "x": -9.5,
    "z": -1.0,
    "r": 0.6
   },
   {
    "x": -8.6,
    "z": -1.0,
    "r": 0.6
   },
   {
    "x": -7.7,
    "z": -1.0,
    "r": 0.6
   },
   {
    "x": -6.8,
    "z": -1.0,
    "r": 0.6
   },
   {
    "x": -5.9,
    "z": -1.0,
    "r": 0.6
   },
   {
    "x": -5.0,
    "z": -1.0,
    "r": 0.6
   }
  ],
  "mailbox": {
   "x": 8.0,
   "z": 15.35
  },
  "fence": {
   "type": "white picket",
   "h": 0.9,
   "sides": "left,right to house front; privacy behind"
  },
  "start": {
   "x": -13.5,
   "z": 7.75,
   "heading": 1.5707963
  },
  "mow_area_m2": 253,
  "mow_minutes_at_1_3": 8,
  "neighbors": [
   {
    "side": "street",
    "x": -65.0,
    "z": -4.75,
    "yaw": 0,
    "type": "bungalow",
    "w": 8.5,
    "d": 8.0,
    "floors": 1,
    "roof": "front-gable",
    "garage": null,
    "lawn": {
     "x": -64.0,
     "z": 5.75,
     "w": 30.0,
     "d": 12.0
    },
    "tree": {
     "x": -61.5,
     "z": 14.75,
     "canopy": 2.6
    }
   },
   {
    "side": "street",
    "x": -31.5,
    "z": -6.550000000000001,
    "yaw": 0,
    "type": "ranch",
    "w": 13.0,
    "d": 8.0,
    "floors": 1,
    "roof": "hip",
    "garage": "side",
    "lawn": {
     "x": -32.0,
     "z": 4.85,
     "w": 30.0,
     "d": 13.8
    },
    "tree": {
     "x": -35.0,
     "z": 14.75,
     "canopy": 2.6
    }
   },
   {
    "side": "street",
    "x": 31.5,
    "z": -5.15,
    "yaw": 0,
    "type": "colonial",
    "w": 10.0,
    "d": 8.0,
    "floors": 2,
    "roof": "side-gable",
    "garage": null,
    "lawn": {
     "x": 32.0,
     "z": 5.55,
     "w": 30.0,
     "d": 12.4
    },
    "tree": {
     "x": 35.0,
     "z": 14.75,
     "canopy": 2.6
    }
   },
   {
    "side": "street",
    "x": 65.0,
    "z": -7.199999999999999,
    "yaw": 0,
    "type": "cape",
    "w": 9.0,
    "d": 8.5,
    "floors": 1,
    "roof": "front-gable",
    "garage": null,
    "lawn": {
     "x": 64.0,
     "z": 4.65,
     "w": 30.0,
     "d": 14.2
    },
    "tree": {
     "x": 62.0,
     "z": 14.75,
     "canopy": 2.6
    }
   },
   {
    "side": "across",
    "x": -32.0,
    "z": 38.25,
    "yaw": 3.141592653589793,
    "type": "bungalow",
    "w": 8.5,
    "d": 8.0,
    "floors": 1,
    "roof": "front-gable",
    "garage": null,
    "lawn": {
     "x": -32.0,
     "z": 30.75,
     "w": 30.0,
     "d": 6.0
    },
    "tree": null
   },
   {
    "side": "across",
    "x": 0.0,
    "z": 38.25,
    "yaw": 3.141592653589793,
    "type": "ranch",
    "w": 13.0,
    "d": 8.0,
    "floors": 1,
    "roof": "hip",
    "garage": "side",
    "lawn": {
     "x": 0.0,
     "z": 30.75,
     "w": 30.0,
     "d": 6.0
    },
    "tree": null
   },
   {
    "side": "across",
    "x": 32.0,
    "z": 38.25,
    "yaw": 3.141592653589793,
    "type": "colonial",
    "w": 10.0,
    "d": 8.0,
    "floors": 2,
    "roof": "side-gable",
    "garage": null,
    "lawn": {
     "x": 32.0,
     "z": 30.75,
     "w": 30.0,
     "d": 6.0
    },
    "tree": null
   }
  ]
 },
 {
  "key": "stadium",
  "name": "Stadium",
  "kind": "stadium",
  "w": 145.4,
  "d": 114.0,
  "pitch": {
   "w": 105.0,
   "d": 68.0,
   "line": 0.12
  },
  "lawns": [
   {
    "x": 0,
    "z": 0,
    "w": 115.0,
    "d": 74.0
   }
  ],
  "apron": {
   "width": 4.0,
   "surface": "concrete",
   "color": "#cfc9b4"
  },
  "boards": {
   "offset_from_line": 4.0,
   "h": 0.9,
   "colors": [
    "#fef4b9",
    "#fcb715",
    "#e7dcc0",
    "#cf472a"
   ],
   "panel_w": 6.0,
   "note": "рекламные щиты без надписей, вдоль боковых линий и за воротами, разрыв 7 м напротив ворот"
  },
  "stands": [
   {
    "side": "far",
    "x": 0,
    "z": -48.0,
    "w": 109.0,
    "d": 14.0,
    "rows": 16,
    "row_d": 0.8,
    "row_h": 0.4,
    "faces": "+z",
    "roof": true
   },
   {
    "side": "left",
    "x": -66.1,
    "z": 0,
    "w": 9.2,
    "d": 68.0,
    "rows": 10,
    "row_d": 0.8,
    "row_h": 0.4,
    "faces": "+x",
    "roof": false
   },
   {
    "side": "near",
    "x": 0,
    "z": 44.0,
    "w": 109.0,
    "d": 6.000000000000001,
    "rows": 6,
    "row_d": 0.8,
    "row_h": 0.4,
    "faces": "-z",
    "roof": false
   },
   {
    "side": "right",
    "x": 64.5,
    "z": 0,
    "w": 6.000000000000001,
    "d": 68.0,
    "rows": 6,
    "row_d": 0.8,
    "row_h": 0.4,
    "faces": "-x",
    "roof": false
   }
  ],
  "goals": [
   {
    "x": -52.5,
    "z": 0,
    "side": -1
   },
   {
    "x": 52.5,
    "z": 0,
    "side": 1
   }
  ],
  "goal_spec": {
   "inner_w": 7.32,
   "inner_h": 2.44,
   "post": 0.12,
   "net_depth_bottom": 2.0,
   "net_depth_top": 0.8,
   "net_mesh": 0.12
  },
  "corner_flags": {
   "h": 1.5,
   "flag": [
    0.45,
    0.35
   ],
   "color": "#fcb715"
  },
  "markings": {
   "source": "FIFA Laws of the Game, Law 1",
   "line_width": 0.12,
   "center_circle_r": 9.15,
   "penalty_area": [
    16.5,
    40.32
   ],
   "goal_area": [
    5.5,
    18.32
   ],
   "penalty_spot": 11.0,
   "penalty_arc_r": 9.15,
   "corner_arc_r": 1.0,
   "center_spot_r": 0.15,
   "penalty_spot_r": 0.11
  },
  "start": {
   "x": 0.0,
   "z": 0.0,
   "heading": 1.5707963267948966
  },
  "menu_zones": [
   {
    "kind": "off the grass by more than 2.4 m (current rule)"
   }
  ],
  "holes": [],
  "note": "стенды: far — главная трибуна с крышей; near и right — низкие (камера смотрит с их стороны)",
  "mow_area_m2": 8510,
  "mow_minutes_at_1_3": 262
 }
]
