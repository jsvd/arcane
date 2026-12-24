const canvas = document.querySelector<HTMLCanvasElement>("#game")!;
const context = canvas.getContext("2d")!;
context.font = "24px sans-serif";
context.fillText("Hello", 40, 60);
