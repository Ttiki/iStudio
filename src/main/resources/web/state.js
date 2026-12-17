"use strict";

const EXAMPLE = `activity workshops "Facilitate team workshops"
output teams "Teams formed"
outcome collaboration "Collaboration"
impact community "Community strengthened"
impact research "Research partnerships"
link workshops -> teams
link teams -> collaboration
link collaboration -> community
link collaboration -> research`;

const state = {
    data: null,
    compiledSource: null,
    compileSequence: 0,
    selected: null,
    from: null,
    positions: {},
    layerSignatures: {},
    timer: null,
    view: "topology",
    zoom: 1,
    panX: 0,
    panY: 0
};

// Keep these values aligned with the card dimensions in styles.css.
const CARD_WIDTH = 168;
const CARD_HEIGHT = 68;

const source = $("#source");
try {
    source.value = localStorage.getItem("istudio-source") || EXAMPLE;
} catch {
    source.value = EXAMPLE;
}