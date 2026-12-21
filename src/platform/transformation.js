module.exports = modelTransformation;
// OJO este fichero debe ser el mismo que services/transformation.js

var geographicClasses = [
  "Point",
  "MultiPoint",
  "LineString",
  "MultiLineString",
  "Polygon",
  "MultiPolygon",
  "Geometry",
];

function modelTransformation(input) {
  if (
    input.data &&
    input.data.dataModel &&
    input.data.dataModel.entities &&
    input.data.forms &&
    input.data.lists
  )
    return input;
  let ret = {};
  ret.features = input.features;
  ret.data = {};
  ret.data.basicData = basicData(input.basicData);
  if (input.data?.dataModel) {
    // Generado por gisdsl, que ya incluye el modelo de datos en CLI
    ret.data.dataModel = input.data.dataModel;
  } else {
    // Hecho con la interfaz gráfica - spec GUI
    ret.data.dataModel = dataModel(input.dataModel);
  }
  // spl-js-engine's derivation-engine.js runs modelTransformation (this
  // function) BEFORE featureModel.completeFeatureSelection(), so
  // ret.features here is the raw spec.json feature list, not the completed
  // one the templates themselves see as `feature.*`. GUI_Forms is almost
  // never in the raw list directly -- it's pulled in by completion via
  // model.xml's one constraint on it, `MV_DetailOnClick -> GUI_Forms` -- so
  // checking ret.features alone left data.forms == [] even though every
  // template saw feature.GUI_Forms === true, and every "view detail" link
  // (InformationPopup.vue, WMSInformation.vue) pushed to a route that was
  // never registered. Checking MV_DetailOnClick too mirrors that one
  // constraint exactly; if model.xml ever grows another rule implying
  // GUI_Forms, this needs revisiting (the real fix is completing the
  // feature selection before calling modelTransformation, in spl-js-engine
  // itself -- out of scope here since that engine is shared by every
  // product built on this platform).
  if (
    ret.features.indexOf("GUI_Forms") !== -1 ||
    ret.features.indexOf("MV_DetailOnClick") !== -1
  ) {
    ret.data.forms = forms(ret.data.dataModel.entities, ret.features);
  } else {
    ret.data.forms = [];
  }
  ret.data.gui = gui(ret.features, input.basicData.name);
  if (ret.features.indexOf("GUI_Lists") !== -1) {
    ret.data.lists = lists(
      ret.data.dataModel.entities,
      ret.features,
      geographicClasses,
      ret.data.forms
    );
  } else {
    ret.data.lists = [];
  }
  ret.data.menus = menus(ret, input);
  ret.data.mapViewer = mapViewer(input.mapViewer);
  ret.data.chartViewer = input.chartViewer;
  /* names of the .model3 files the user staged: the bundled demo model is only shipped when there are none */
  ret.data.processModels = input.processModels || [];
  ret.data.statics = statics(input.statics);
  return ret;
}

// gp-gis-dsl never sets "cached", so styles never got published in GeoServer. Default to true.
function mapViewer(input) {
  if (!input || !Array.isArray(input.styles)) return input;
  return {
    ...input,
    styles: input.styles.map((style) => ({
      cached: true,
      ...style,
    })),
  };
}

function normalize(str, upper) {
  return str
    .normalize("NFKD")
    .replace(/[\u0300-\u036F]/g, "")
    .replace(/[-_]+/g, " ")
    .replace(/[^\w\s]/gi, "")
    .replace(/\s(.)/g, function ($1) {
      return $1.toUpperCase();
    })
    .replace(/\s/g, "")
    .replace(/^(.)/, function ($1) {
      return upper ? $1.toUpperCase() : $1.toLowerCase();
    });
}

function basicData(input) {
  return {
    index: {
      component: "STATIC",
      view: "welcome",
    },
    languages:
      input.languages && input.languages.length > 0
        ? input.languages
        : ["en", "es", "gl"],
    name: input.name,
    packageInfo: {
      artifact: normalize(input.name).toLowerCase(),
      group: "es.udc.lbd.gisspl",
    },
    database: input.database,
    extra: input.extra,
    SRID: input.SRID,
    version: input.version,
  };
}

function enums(input) {
  return input.map((e) => {
    return {
      name: normalize(e.name, true),
      values: e.values,
    };
  });
}

function entities(input) {
  return input.map((e) => {
    return {
      name: normalize(e.name, true),
      properties: properties(e),
      displayString: "$" + _getDisplayString(e, input),
      superclass: e.superclass?.name,
      abstract: e.abstract,
      traceable: e.traceable,
      // displayString: '$id'
    };
  });
}

function properties(entity) {
  const ret = [];

  entity.properties.forEach((p) => {
    if (p.name === "id") {
      ret.push({
        name: "id",
        class: "Long (autoinc)",
        pk: true,
        required: true,
        unique: true,
      });
    } else {
      ret.push({
        name: p.name,
        class: normalize(p.class, true),
        required: p.required,
        unique: p.unique,
        patternType: p.patternType,
        pattern: p.pattern,
        min: p.min,
        max: p.max,
      });
    }
  });

  return ret;
}

function relationships(ret, input) {
  const rels = input.cells.filter((o) => o.type === "custom.Association");
  let source, target;

  rels.forEach((r) => {
    source = findEntityByName(
      normalize(findEntityById(r.source.id, input.cells).name, true),
      ret
    );
    target = findEntityByName(
      normalize(findEntityById(r.target.id, input.cells).name, true),
      ret
    );

    source.properties.push({
      name: r.sourceOpts.label || normalize(target.name),
      class: target.name,
      owner: _getRelationshipOwner(r, r.source.id),
      bidirectional: r.targetOpts.label || normalize(source.name),
      multiple: multiple(r.sourceOpts.multiplicity),
      required: required(r.sourceOpts.multiplicity),
    });

    target.properties.push({
      name: r.targetOpts.label || normalize(source.name),
      class: source.name,
      owner: _getRelationshipOwner(r, r.target.id),
      bidirectional: r.sourceOpts.label || normalize(target.name),
      multiple: multiple(r.targetOpts.multiplicity),
      required: required(r.targetOpts.multiplicity),
    });
  });

  return ret;
}

function _getDisplayString(entity, entities) {
  const displayString = entity.properties.find((e) => e.displayString);

  if (!displayString && entity.superclass) {
    return _getDisplayString(
      entities.find((e) => e.name === entity.superclass.name),
      entities
    );
  } else if (displayString) {
    return displayString.name;
  } else {
    return "id";
  }
}

function _getRelationshipOwner(rel, entityId) {
  let isSource = rel.source.id === entityId;
  let relType =
    (multiple(rel.targetOpts.multiplicity) ? "Many" : "One") +
    "To" +
    (multiple(rel.sourceOpts.multiplicity) ? "Many" : "One");
  /*
   * in OneToMany/ManyToOne relationships Many side is owner
   * for rest of cases source side is owner by default
   */
  if (relType === "OneToMany") return !isSource;
  else return isSource;
}

function findEntityById(id, col) {
  return col.find((o) => o.id === id);
}

function findEntityByName(name, col) {
  return col.find((o) => o.name === name);
}

function multiple(multiplicity) {
  return (
    ["1", "0..1"].find(function (a) {
      return a === multiplicity;
    }) == null
  );
}

function required() {
  return false;
  // return [ '1' ].find(function(a) {
  //   return a == multiplicity;
  // }) != null;
}

function dataModel(input) {
  let ret = {};

  ret.enums = enums(input.cells.filter((o) => o.type === "custom.Enum"));
  ret.entities = entities(input.cells.filter((o) => o.type === "custom.Class"));
  relationships(ret.entities, input);

  return ret;
}

function statics(input) {
  return input;
}

function forms(entities, features) {
  return entities.map((e) => {
    const properties = _getProperties(e, entities);
    return {
      id: e.name + " Form",
      properties: _sortProperties(properties, e),
      entity: e.name,
      abstract: e.abstract,
    };
  });
}

function gui(features, name) {
  const ret = {
    settings: {
      font: {
        family: "Arial",
        size: "14px",
      },
      colorset: ["#fff", "#eee", "#777", "#555", "#577492", "#333", "#222"],
      header: {
        type: "Text",
        text: name,
      },
    },
  };
  ret.design = "4";
  return ret;
}

function lists(entities, features, geographicClasses, forms) {
  return entities
    .filter(function (context) {
      return !context.abstract;
    })
    .map((e) => {
      const entityForm = _getForm(e.name, forms);
      const properties = _getProperties(e, entities, forms);
      return {
        id: e.name + " List",
        abstract: e.abstract,
        properties: _sortProperties(properties, e),
        entity: e.name,
        form: entityForm?.id,
        sorting: features.indexOf("GUI_L_Sortable") !== -1,
        searching: features.indexOf("GUI_L_F_BasicSearch") !== -1,
        filtering: features.indexOf("GUI_L_F_RowFilter") !== -1,
        formLink: features.indexOf("GUI_L_FormLink") !== -1,
      };
    });
}

function _getForm(entityName, forms) {
  return forms.find((f) => f.entity === entityName);
}

function _getProperties(e, entities, forms = []) {
  const properties = forms.length
    ? _getPropertiesLists(e, forms)
    : _getPropertiesForms(e);
  const superclass = e.superclass
    ? entities.find((entity) => entity.name === e.superclass)
    : null;

  return superclass
    ? properties.concat(_getProperties(superclass, entities, forms))
    : properties;
}

function _getPropertiesLists(e, forms) {
  return e.properties
    .filter(
      (p) =>
        (p.owner === undefined || p.owner) &&
        _isPublic(p) &&
        geographicClasses.indexOf(p.class) === -1
    )
    .map((p) => {
      return {
        property: p.name,
        form: _getForm(e.name, forms)?.id,
        owner: e.name,
      };
    });
}

function _getPropertiesForms(e) {
  const sortedProperties = e.properties
    .filter(_isPublic)
    .filter((p) => !geographicClasses.includes(p.class))
    .concat(e.properties.filter((p) => geographicClasses.includes(p.class)));

  return sortedProperties
    .filter((p) => p.owner === undefined || p.owner)
    .map((p) => {
      return {
        property: p.name,
        viewing: true,
        editing: p.name !== "id",
        owner: e.name,
      };
    });
}

// Hidden in the QGIS attribute table, or only data for the map (label text): not in lists or
// forms. The same rule as isPublicProperty in extra.js.
function _isPublic(p) {
  return !p.hidden && !p.internal;
}

function _sortProperties(props, entity) {
  const displayString = entity.displayString.replace("$", "");
  const idProp = props.find((p) => p.property === "id");
  const displayProp = props.find((p) => p.property === displayString);

  props = props.filter((p) => p !== idProp && p !== displayProp);

  return (displayProp !== idProp ? [idProp, displayProp] : [idProp])
    .filter(Boolean)
    .concat(props);
}

function menus(product) {
  const ret = [];

  switch (product.data.gui.design) {
    case "1":
      ret.push({ id: "top", elements: [] });
      break;
    case "2":
      ret.push({ id: "top", elements: [] });
      ret.push({ id: "left", elements: [] });
      break;
    case "3":
      ret.push({ id: "top", elements: [] });
      ret.push({ id: "right", elements: [] });
      break;
    case "4":
      return [];
    case "5":
      ret.push({ id: "left", elements: [] });
      break;
    case "6":
      ret.push({ id: "right", elements: [] });
      break;
  }

  if (product.features.indexOf("GUI_Lists") !== -1) {
    ret[0].elements.push(listMenu(product.data.lists));
  }
  ret[0].elements.push(listComponents(product.features));
  if (product.features.indexOf("GUI_L_ViewListAsMap") !== -1) {
    ret[0].elements.push(
      listMaps(product.data.dataModel.entities, product.features)
    );
  }
  return ret;
}

function listMenu(lists) {
  return {
    id: "Lists",
    type: "MENU",
    elements: lists.map((l) => {
      return {
        id: l.id,
        type: "VIEW",
        view: {
          component: "LIST",
          view: l.id,
        },
      };
    }),
    access: {
      admin: true,
      logged: true,
    },
  };
}

function listComponents(features) {
  return {
    id: "Components",
    type: "MENU",
    elements: features
      .filter((f) => featureMenu(f, features))
      .map((f) => featureMenu(f, features)),
    access: {
      admin: true,
      logged: true,
    },
  };
}

function listMaps(entities, features) {
  return {
    id: "Maps",
    type: "MENU",
    elements: entities
      .filter((e) =>
        e.properties.find((p) => geographicClasses.indexOf(p.class) !== -1)
      )
      .map((e) => {
        return {
          id: e.name + " Map",
          type: "VIEW",
          view: {
            component: "MAP",
            view:
              "mapViewer({ layers: '" +
              e.properties
                .filter((p) => geographicClasses.indexOf(p.class) !== -1)
                .map((p) => normalize(e.name) + "-" + normalize(p.name)) +
              "'" +
              (features.indexOf("GUI_L_LocateInMap") !== -1
                ? ", item: null"
                : "") +
              " })",
          },
        };
      }),
    access: {
      admin: true,
      logged: true,
    },
  };
}

function featureMenu(feature, features) {
  switch (feature) {
    case "DM_DI_DF_Shapefile":
      return view("GIS_DATA_IMPORT", "Shapefile Importer");
    case "MapViewer":
      var theView = "mapViewer";
      if (features.indexOf("GUI_L_LocateInMap") !== -1) {
        theView += "({ layers: null, item: null })";
      } else if (features.indexOf("GUI_L_ViewListAsMap") !== -1) {
        theView += "({ layers: null })";
      }
      return {
        id: "Map viewer",
        type: "VIEW",
        view: {
          component: "MAP",
          view: theView,
        },
      };
  }
  return null;
}

function view(comp, view) {
  return {
    id: view,
    type: "VIEW",
    view: {
      component: comp,
      view: view,
    },
  };
}
