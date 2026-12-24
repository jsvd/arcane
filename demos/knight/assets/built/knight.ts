// Built from knight.assets.json. Do not edit: change the sources and build again.
export const knight = {
  id: "knight",
  primarySheet: "knight.11e7fb1ddce4.png",
  channels: {"emissive":"knight.emissive.db0df6ae8469.png"},
  sheetWidth: 102,
  sheetHeight: 96,
  sprites: {
    "idle": {
      fps: 2,
      loop: true,
      frames: [
        {"x":1,"y":1,"w":32,"h":30,"pivot":{"x":9,"y":30},"points":{"hand":{"x":14,"y":17}},"shapes":{"body":{"x":4,"y":8,"w":10,"h":22}}},
        {"x":35,"y":1,"w":32,"h":30,"pivot":{"x":9,"y":30},"points":{"hand":{"x":14,"y":18}},"shapes":{"body":{"x":4,"y":8,"w":10,"h":22}}},
      ],
    },
    "walk": {
      fps: 8,
      loop: true,
      frames: [
        {"x":69,"y":1,"w":32,"h":30,"pivot":{"x":9,"y":30},"points":{"hand":{"x":14,"y":18}},"shapes":{"body":{"x":4,"y":8,"w":10,"h":22}}},
        {"x":1,"y":33,"w":32,"h":30,"pivot":{"x":9,"y":30},"points":{"hand":{"x":14,"y":17}},"shapes":{"body":{"x":4,"y":8,"w":10,"h":22}}},
        {"x":35,"y":33,"w":32,"h":30,"pivot":{"x":9,"y":30},"points":{"hand":{"x":14,"y":18}},"shapes":{"body":{"x":4,"y":8,"w":10,"h":22}}},
        {"x":69,"y":33,"w":32,"h":30,"pivot":{"x":9,"y":30},"points":{"hand":{"x":14,"y":17}},"shapes":{"body":{"x":4,"y":8,"w":10,"h":22}}},
      ],
    },
    "attack": {
      fps: 10,
      loop: false,
      frames: [
        {"x":1,"y":65,"w":32,"h":30,"pivot":{"x":9,"y":30},"points":{"hand":{"x":15,"y":14}},"shapes":{"body":{"x":4,"y":8,"w":11,"h":22},"blade":{"x":14,"y":1,"w":3,"h":9}}},
        {"x":35,"y":65,"w":32,"h":30,"pivot":{"x":9,"y":30},"points":{"hand":{"x":16,"y":15}},"shapes":{"body":{"x":4,"y":8,"w":11,"h":22},"blade":{"x":18,"y":2,"w":9,"h":10}}},
        {"x":69,"y":65,"w":32,"h":30,"pivot":{"x":9,"y":30},"points":{"hand":{"x":15,"y":17}},"shapes":{"body":{"x":4,"y":8,"w":11,"h":22},"blade":{"x":19,"y":16,"w":12,"h":3}}},
      ],
    },
  },
};
