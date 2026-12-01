/******************************************************************************
 * PROJETO: Chassi de referência - Unmanned Ground Vehicle - Autonomous Mobile Robot / Rocket Tank
 * AUTOR:   CFSJ TECH - Engenharia 3D (modelo de referência, não é peça a imprimir)
 *
 * OBJETIVO
 * Geometria cotada do chassi, para servir de referência única a quem constrói o
 * gêmeo 3D no painel (WebGL) ou qualquer outro visual do robô. Só os volumes do
 * chassi/esteiras são modelados; eletrônica, cabos e porta-pilhas não estão aqui.
 *
 * FONTE ÚNICA (medido, não estimado)
 * Datasheets_Manuais/Rocket_Tank/Desenho_Tecnico_Dimensoes_Rocket-TankV1.0.pdf
 * (desenho técnico oficial da RoboCore), repassado em
 * docs/robotica/referencia-fotos-2026-11-29.md:
 *   175 x 152 x 79,5 mm (chassi); entre-eixos 116 mm; 405 g (chassi nu);
 *   largura útil entre esteiras ~100 mm; eixos das rodas com 5,25 mm de
 *   diferença de altura entre as pontas (não modelada aqui — ver NOTA 2).
 *
 * O QUE NÃO É MEDIDO (marcado como ESTIMADO, não usar para controle/colisão)
 * - Posição e altura da torre do LiDAR em relação ao centro do chassi
 *   (~4 cm para a ponta A, topo do LiDAR a ~17 cm do chão): estimativa por
 *   foto em perspectiva, +/- 1 cm, do mesmo arquivo de referência.
 * - Altura do perfil da esteira (não há cota própria no desenho consultado):
 *   assumida igual à altura do chassi, só para preencher o volume visualmente.
 *
 * NOTA 1 — Geometria física real: ESTEIRAS (skid-steer), não rodas livres.
 * Confirmado pela Reverse Engineering a partir do mesmo desenho e de config.h
 * ("RoboCore Vespa + Rocket Tank"). Qualquer simulação de movimento deve girar
 * as duas esteiras (cinemática skid-steer), não rodas independentes.
 *
 * NOTA 2 — Cotas do desenho: altura de 79,5 mm; cada esteira com (152 - 100) / 2 = 26 mm
 * de largura (100 mm livres entre elas). CHASSI_FOLGA_MM, em controle.h, é margem de
 * segurança do software, não medida física.
 *
 * EXPORTAÇÃO
 * openscad -o Chassi_RocketTank.stl Chassi_RocketTank.scad
 ******************************************************************************/

/* [Cotas medidas (desenho oficial RoboCore)] */
chassi_compr = 175;      // eixo X (comprimento), medido
chassi_larg  = 152;      // eixo Y (largura total, inclui esteiras), medido
chassi_alt   = 79.5;     // eixo Z (altura), medido
entre_eixos  = 116;      // distância entre os eixos das esteiras, medido
esteira_vao  = 100;      // largura útil livre entre as esteiras, medido

/* [Estimativas, marcadas — não usar para colisão/controle] */
lidar_dx_estimado = 40;   // deslocamento do centro do LiDAR rumo à ponta A (+X), +/- 10 mm
lidar_topo_solo_estimado = 170; // altura do topo do LiDAR ao solo (mm), +/- 10 mm

/* [Derivado] */
esteira_larg = (chassi_larg - esteira_vao) / 2; // 26 mm, cálculo direto das cotas medidas

$fn = 48;

// ============================================================================
// Ponta A = lado do LiDAR/Vespa (+X). Ponta B = lado da bateria/voltímetro (-X).
// Ainda não confirmado qual lado o robô usa como frente de navegação.
// ============================================================================

module corpo_central() {
    translate([0, 0, chassi_alt/2])
    color("DimGray")
    cube([chassi_compr, esteira_vao, chassi_alt], center=true);
}

module esteira(lado_y) {
    // lado_y = +1 (esteira da ponta A ao olhar de cima) ou -1
    translate([0, lado_y * (esteira_vao/2 + esteira_larg/2), chassi_alt/2])
    color("Black")
    cube([chassi_compr, esteira_larg, chassi_alt], center=true);
}

module eixos_referencia() {
    // Só documentação visual do entre-eixos (116 mm); não é peça real.
    color("Red")
    for (x = [-entre_eixos/2, entre_eixos/2])
        translate([x, 0, chassi_alt/2])
        rotate([90,0,0])
        cylinder(d=3, h=chassi_larg + 10, center=true);
}

module torre_lidar() {
    // Reaproveita a torre já modelada e cotada (Modelo_3D_Suporte_LiDAR), em vez
    // de recriar a geometria: mesma peça, só posicionada sobre o chassi.
    translate([lidar_dx_estimado, 0, chassi_alt])
    import("../Modelo_3D_Suporte_LiDAR/Suporte_LiDAR_LD14P/Torre_LiDAR_RocketTank_v2.stl");
}

corpo_central();
esteira(1);
esteira(-1);
eixos_referencia();
torre_lidar();

// Seta "ponta A" (+X), só para orientação visual, sem relação com lidar_offset.
translate([chassi_compr/2 + 15, 0, chassi_alt/2])
color("Yellow")
cylinder(d1=0, d2=14, h=20, $fn=12);
