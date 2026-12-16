/*
 * GeoServer computes a heatmap over the area of each request and scales its colours to the
 * densest point in it. Asked for in tiles, every tile gets a colour scale of its own and the
 * tile edges show, so these layers are requested as one image of the visible map.
 */

export function isHeatmapLayer(layerJson, styles) {
  if (!layerJson.defaultStyle) return false;
  const style = ((styles && styles.styles) || []).find((s) => s.name === layerJson.defaultStyle || s.id === layerJson.defaultStyle);
  return !!(style && style.sld && style.sld.indexOf("vec:Heatmap") !== -1);
}

export function getMapParams(wmsParams, bounds, size, crs) {
  const sw = crs.project(bounds.getSouthWest());
  const ne = crs.project(bounds.getNorthEast());
  const modern = parseFloat(wmsParams.version) >= 1.3;
  const latitudeFirst = modern && crs.code === "EPSG:4326";
  const bbox = latitudeFirst ? [sw.y, sw.x, ne.y, ne.x] : [sw.x, sw.y, ne.x, ne.y];
  const params = Object.assign({}, wmsParams, { width: size.x, height: size.y, bbox: bbox.join(",") });
  delete params.tileSize;
  params[modern ? "crs" : "srs"] = crs.code;
  return params;
}

/* Makes an L.TileLayer.WMS draw itself as a single image that follows the view. The layer object
   stays the same, so whatever holds it (the layer manager, filters, styles) keeps working. */
export function drawAsSingleImage(L, layer) {
  let map = null;
  let overlay = null;
  const url = () => {
    const params = getMapParams(layer.wmsParams, map.getBounds(), map.getSize(), map.options.crs);
    return layer._url + L.Util.getParamString(params, layer._url);
  };
  const clear = () => {
    if (overlay) overlay.remove();
    overlay = null;
  };
  const refresh = () => {
    if (!map) return;
    const zoom = map.getZoom();
    const { minZoom, maxZoom } = layer.options;
    if ((minZoom && zoom < minZoom) || (maxZoom && zoom > maxZoom)) return clear();
    const next = L.imageOverlay(url(), map.getBounds(), { opacity: layer.options.opacity });
    const previous = overlay;
    overlay = next;
    next.once("load error", () => previous && previous.remove());
    next.addTo(map);
  };
  layer.onAdd = function (target) {
    map = target;
    map.on("moveend", refresh);
    refresh();
    return this;
  };
  layer.onRemove = function () {
    map.off("moveend", refresh);
    clear();
    map = null;
    return this;
  };
  layer.redraw = function () {
    refresh();
    return this;
  };
  layer.setOpacity = function (opacity) {
    this.options.opacity = opacity;
    if (overlay) overlay.setOpacity(opacity);
    return this;
  };
  layer.setZIndex = function (zIndex) {
    this.options.zIndex = zIndex;
    return this;
  };
  return layer;
}
