Version 0.1
Note:
The program convert Vscheme from
- Vmod 0.1.3
- VS 2.3.0 beta 5
- Create 0.5.1
- Clockwork 0.1.13
to
- Vmod 1.9.0
- VS 2.4.7
- Create 6.0.8
- Clockwork 0.5.6
Different minor version might or might not work.

Correctly converted now:
-Basic schematic
-Multipship schematic
-Different types of constrains (connection, scale, disable collision)
  - not tested: rope, hydraulic, sync rotation and many others
-Physic bearing
-Contraption on mechanical bearing, flap bearing, cannon mount etc.
  - (original flap bearing is converted to smart flap bearing because of clockwork update)

Not implemented yet/known issue:
-Drive-by-wire connection are not convertor
-Track will bug, remove them before/after convert 
