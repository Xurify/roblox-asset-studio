// The light a new Studio place starts with, used for models because they carry none of their own.
// Values are from memory of Studio's Baseplate template, not read from a file.
export const TEMPLATE = {
	lighting: {
		clock: 14.5,
		latitude: 0,
		brightness: 3,
		ambient: [0.275, 0.275, 0.275],
		outdoor: [0.275, 0.275, 0.275],
		diffuse: 1,
		specular: 1,
		exposure: 0,
		shadows: true,
		softness: 0.2,
	},
	atmosphere: { density: 0.3, offset: 0.25, color: [0.78, 0.78, 0.78], decay: [0.416, 0.439, 0.49], glare: 0, haze: 0 },
	effects: { bloom: { intensity: 1, size: 24, threshold: 2 } },
};
